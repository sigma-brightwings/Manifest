/* combat.js — hulls, weapons, damage, and the law's opinion of you.
 *
 * The design brief is FE2 crossed with Battlecruiser: fixed guns you aim
 * with the nose, an auto-turret you buy and forget, homing missiles, and a
 * legal system that only knows what somebody actually told it.
 *
 * Two principles hold everything together:
 *
 *   EVERYTHING THAT FLIES CAN DIE. NPCs get hull points the first time
 *   anything hits them; the player has them from the start. A killed NPC
 *   stops existing on its rail — permanently, this system remembers — and
 *   drops its manifest as the same canisters the jettison system already
 *   knows how to make and scoop.
 *
 *   CRIME IS WITNESSED, NOT OMNISCIENT. Demanding cargo or opening fire is
 *   only a bounty if somebody reports it: either a third party close enough
 *   to hear the victim's distress call at the scene, or the victim itself,
 *   which starts transmitting a few seconds after the attack begins. Kill
 *   it before the call goes out, with nobody else in range, and the law
 *   never hears. This is not a loophole; it is the design.
 */
(function (global) {
  'use strict';

  var V = global.V;
  /* Needed for hashString, which is how a pirate's hold and purse are
   * derived from its registration rather than rolled. Under node the
   * globals are assembled by the test harness in load order; the require
   * fallback is what lets combat.js be pulled in on its own. */
  var RNG = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);
  /* Needed for the two slipspace modules, which are catalogue entries here
   * and design — price, wake factor, resist factor — over there. Same
   * fallback and the same reason: this file has to be loadable alone, and a
   * dependency that only holds because galaxy.js happens to pull slipspace
   * in first is a dependency waiting to break. */
  var Slip = global.Slipspace ||
             (typeof require !== 'undefined' ? require('./slipspace.js') : null);

  /* ---- catalogues -------------------------------------------------------
   * Prices in credits. Ranges in km, damage in hull points, cooldowns in
   * seconds. Standoffs in the encounter code are 18-45 km, so gun ranges
   * sit just inside them: a pirate holding station on you is holding
   * station inside your beam's reach, which is the tension the standoff
   * distance was always waiting to have. */
  /* ---- lasers -----------------------------------------------------------
   * Three classes by emitter size, rated in MEGAWATTS DRAWN, and three
   * varieties by how the energy is delivered. The megawatt figure is not
   * decoration: it is checked against the hull's reactor (see HULLS below),
   * and it is what stops a Talon carrying a capital-grade gun.
   *
   * THE VARIETIES ARE NOT A LADDER. They differ in delivery, and the shield
   * comment further down already tells us why that matters — the energy
   * shield is a BUCKET, so it soaks an instantaneous load and fails against
   * one that never stops arriving:
   *
   *   pulse         discrete bolts     x0.6 vs shield, x1.2 vs hull
   *   intermittent  burst              x1.0 / x1.0
   *   beam          continuous         x1.5 vs shield, x0.7 vs hull
   *
   * So the loadout decision is real, and it is exactly what fire groups are
   * for: carry a beam to strip the shield and a pulse to open the hull.
   *
   * `heat` is units/second put into your OWN hull while firing. Read it
   * against sim.js: BASE_HEAT_SHED is 18/s bare, HEAT_LIMIT is 100. A C1
   * beam (12) is free forever; a C2 beam (26) gives about twelve seconds of
   * trigger; a C3 beam (45) gives under four. The ablative heat shield
   * sheds 130/s and covers all of them — which is how a re-entry module
   * becomes combat gear. */
  var LASER_DELIVERY = {
    pulse:        { vsShield: 0.6, vsHull: 1.2 },
    intermittent: { vsShield: 1.0, vsHull: 1.0 },
    beam:         { vsShield: 1.5, vsHull: 0.7 }
  };

  /* ---- what a beam is made of --------------------------------------------
   * The TIER is the particle, and the particle decides how damage behaves
   * with distance. This is the one place in the catalogue where a real
   * physical property hands over the balance number instead of taste.
   *
   *   photon     massless, does not decay. No falloff at all, and the
   *              longest reach — paid for in damage, not in range.
   *   pion/kaon  charged pion lifetime ~26 ns, kaon ~12 ns: 100-200x
   *              shorter-lived than a muon at the same accelerator gamma,
   *              so the beam loses coherence fast. Brutal up close,
   *              worthless at distance. The brawler's gun.
   *   muon       ~2.2 microseconds, long enough that time dilation carries
   *              it across a real gap. The only tier that holds its damage
   *              out to range, and the only one needing an accelerator big
   *              enough to justify what it costs.
   *
   * `falloff` is how much of the damage is lost at maximum range:
   * 0 keeps all of it, 0.85 keeps a seventh. See damageAtRange. */
  /*   proton     (2026-11-09, Astra's linac models.) Stable - it never
   *              decays - but charged and heavy, so a bunch of them pushes
   *              itself apart on the way and arrives as a wider, weaker
   *              spot. Half its damage is gone at full reach: worse than a
   *              muon, far better than a pion. The middle rung. */
  var PARTICLE = {
    photon: { falloff: 0.00, label: 'photon' },
    proton: { falloff: 0.50, label: 'proton' },
    pion:   { falloff: 0.85, label: 'pion' },
    muon:   { falloff: 0.25, label: 'muon' }
  };

  /* SYNDICATE_TRUST is the one number "high enough up with the Syndicate"
   * means everywhere it means anything. Past this standing with `outlaw`
   * you stop paying witnesses (see INTIMIDATE_STANDING below, which is
   * this same constant under its older name) and their own quartermaster
   * will sell you what their own enforcement wing carries. One threshold,
   * because it is one fact about you — the Syndicate has decided you are
   * inside rather than a customer — not two coincidentally equal ones.
   *
   * 70 -> 50, 2026-10-11, Astra: the perks should open at 50. Seventy
   * sat behind most of a career of Syndicate work; fifty is "they know
   * your name", which is when a mob starts treating you as one of theirs. */
  var SYNDICATE_TRUST = 50;
  /* What the navy asks before it will sell you its own gun: the same
   * "they know your name" line the Syndicate draws, for the same reason. */
  var RESTRICTED_STANDING = 50;

  function laser(id, name, particle, variety, price, power, mass, dmg, cooldown,
                 range, heat, color, avail, pitch) {
    var d = LASER_DELIVERY[variety];
    var p = PARTICLE[particle];
    return { id: id, name: name, slot: 'hardpoint', kind: 'gun',
             particle: particle, variety: variety, falloff: p.falloff,
             price: price, power: power, mass: mass,
             dmg: dmg, cooldown: cooldown, range: range, heat: heat,
             vsShield: d.vsShield, vsHull: d.vsHull, color: color,
             minDev: avail[0], minStanding: avail[1],
             minCrime: avail[2] || 0, grey: !!avail[3],
             pitch: pitch };
  }

  /* Damage actually delivered at a distance. Range stays a hard maximum —
   * past it the beam is not worth drawing — but inside it the particle
   * decides the curve. The 1.5 exponent keeps a pion respectable through
   * the first third of its reach and then drops it off a cliff, which is
   * what "close-quarters weapon" should mean in the hands rather than on
   * paper. */
  function damageAtRange(gun, dist) {
    if (!gun) return 0;
    if (dist > gun.range) return 0;
    var f = gun.falloff || 0;
    if (!f) return gun.dmg;
    var x = Math.max(0, Math.min(1, dist / gun.range));
    return gun.dmg * (1 - f * Math.pow(x, 1.5));
  }

  /* The `pitch` on every item is the yard's own copy — what a salesman
   * standing in a cold hangar would actually say about the thing. It is
   * not a stat line; the stat line is right next to it. Where a pitch is
   * unflattering that is deliberate: a catalogue where every entry is
   * enthusiastic is a catalogue nobody reads twice. */
  var GUNS = {
    /* PHOTON — the universal baseline. No falloff, longest reach, least
     * damage per shot. Anyone will sell you one. */
    phpulse: laser('phpulse', 'Photon pulse laser', 'photon', 'pulse',
                   900, 1.8, 1.5, 5, 0.40, 22, 2, '#ff6b5a', [0, -100],
                   'Every hull leaves the yard with one. There is a reason.'),
    phint:   laser('phint', 'Photon intermittent laser', 'photon', 'intermittent',
                   1700, 2.4, 2.0, 13, 1.00, 26, 4, '#ff8f4a', [0, -100],
                   'Hits harder, waits longer. Patience in a housing.'),
    phbeam:  laser('phbeam', 'Photon beam laser', 'photon', 'beam',
                   3100, 3.0, 2.5, 2, 0.12, 30, 12, '#ff3b8a', [0, -100],
                   'Reaches as far as you can aim it. Light does not get tired.'),

    /* PROTON LINAC (2026-11-09) — the working gun. A linear accelerator:
     * drift tubes, a klystron feeding them, protons out of the end. About
     * twice a photon's damage at three-quarters of its reach, about half a
     * pion's at twice its reach, and on sale at any port with a machine
     * shop to anyone at all. What a freighter captain who has been shot at
     * twice buys the third time. */
    linpulse: laser('linpulse', 'Proton pulse linac', 'proton', 'pulse',
                    2600, 3.0, 2.5, 11, 0.40, 18, 3, '#7dffb0', [0.30, -100],
                    'Eleven points a pulse and no apologies for the noise. The drift tubes hum when it is cold.'),
    linint:   laser('linint', 'Proton intermittent linac', 'proton', 'intermittent',
                    4600, 3.8, 3.0, 30, 1.00, 21, 6, '#5fe39a', [0.30, -100],
                    'Two tubes, one shot, thirty points. Count to one between them and it will never let you down.'),
    linbeam:  laser('linbeam', 'Proton beam linac', 'proton', 'beam',
                    7200, 4.8, 3.5, 4, 0.12, 24, 17, '#3fc77f', [0.30, -100],
                    'Holds a beam on a shield until the shield gives up. Mind the klystrons; they mind the heat.'),

    /* PION — the brawler. Enormous close, nearly nothing at its own
     * maximum range. Wants a developed port and a civil word for you. */
    pipulse: laser('pipulse', 'Pion pulse accelerator', 'pion', 'pulse',
                   3400, 4.2, 3.5, 20, 0.40, 11, 5, '#c86bff', [0.45, 0],
                   'Devastating in a knife fight. Bring a knife.'),
    piint:   laser('piint', 'Pion intermittent accelerator', 'pion', 'intermittent',
                   6200, 5.2, 4.0, 52, 1.00, 13, 9, '#a86bff', [0.45, 0],
                   'Fifty-two points, if you are close enough to regret it.'),
    pibeam:  laser('pibeam', 'Kaon beam accelerator', 'pion', 'beam',
                   9800, 6.5, 5.0, 8, 0.12, 15, 26, '#8a5aff', [0.45, 0],
                   'Strips a shield like old paint. You will have to get close.'),

    /* MUON — the only tier that keeps its damage at distance. Reachable,
     * eventually, and priced like an argument you have already won. */
    mupulse: laser('mupulse', 'Muon pulse accelerator', 'muon', 'pulse',
                   14000, 9.0, 7.0, 24, 0.40, 34, 11, '#6bd5ff', [0.70, 10],
                   'Reach without apology. Bring a reactor and a firm opinion.'),
    /* THE MINING LASER (mining rung 3, mining.js). A photon beam tuned to
     * heat a few square metres of rock until a chunk spalls off, not to
     * hurt anything that moves: one point a cycle against a hull, three
     * kilometres of reach. Hold it on a rock and it cuts continuously; every
     * 2 t cut comes off as a piece (about eight seconds on stone, faster on
     * ice, slower on metal - mining.js PIECE_T, HARDNESS), carved out of the
     * rock where the beam was. The scoop does the rest. */
    mininglaser: (function () {
      var g = laser('mininglaser', 'Mining laser', 'photon', 'beam',
                    4800, 2.6, 2.5, 1, 0.12, 3, 8, '#ffd27a', [0.15, -100],
                    'Cuts rock, not ships. Hold it steady and bring a scoop.');
      g.mining = true;
      return g;
    })(),
    /* THE MINING LASER CANNON (2026-10-18). Astra: "works like the pulse
     * laser except it gets fully absorbed by shields, and it has a 3 second
     * cooldown where the mount and capacitors for it glow red, then fade."
     * Each pulse knocks a piece off the face (pulseTonnes, harder rock
     * gives less), at five kilometres where the beam reaches three. Against
     * a ship: a shield soaks the whole shot (`shieldAbsorbs`, splitDamage)
     * and nothing reaches the hull; a ship with no shield up takes it like
     * a pulse. A tool that is a weapon only against the defenceless. The
     * glow is `cooldownGlow`: read off G.gunCool by the hull, the cockpit
     * capacitor bank and the HUD bar. */
    miningcannon: (function () {
      var g = laser('miningcannon', 'Mining laser cannon', 'photon', 'pulse',
                    6200, 3.2, 3.0, 12, 3.0, 5, 10, '#ff6a3a', [0.15, -100],
                    'Knocks a piece off the face from five kilometres. Give the capacitors their three seconds.');
      g.mining = true;
      g.pulseTonnes = 0.75;
      g.piece = 0.75;
      g.shieldAbsorbs = true;
      g.cooldownGlow = true;
      return g;
    })(),
    muint:   laser('muint', 'Muon intermittent accelerator', 'muon', 'intermittent',
                   24000, 11.0, 8.0, 62, 1.00, 40, 18, '#5ab8ff', [0.70, 25],
                   'Sixty-two points, once a second, from further than they can answer.'),
    mubeam:  laser('mubeam', 'Muon beam accelerator', 'muon', 'beam',
                   38000, 13.0, 9.0, 9, 0.16, 46, 45, '#4a9bff', [0.80, 40],
                   'If it is still there after four seconds, check your aim — not the gun.'),

    /* ---- THE GREY MARKET ------------------------------------------------
     * Stocked where somebody can be bought (corruption >= 60, see stockAt),
     * sold to anyone, and built by people who were not being watched.
     *
     * THE RULE THESE HAD TO SATISFY, and it is the one that kept the
     * catalogue empty for so long: a drawback must be a TRADEOFF, not a
     * smaller number. A gun that costs 65% as much and does 65% as much is
     * not a decision, it is a longer route to the same place. So the grey
     * versions keep their damage, their cooldown and very nearly their
     * reach — what they cost you is HEAT and CERTAINTY.
     *
     * Both of those are things the player can already fly around. Heat has
     * sinks, a shed rate and a discipline; a gun that runs at twice the
     * thermal load is a real weapon in the hands of someone who paces their
     * bursts and a liability in the hands of someone who holds the trigger.
     * That makes buying one a statement about how you fly, which is the
     * only kind of purchase worth putting in a shop.
     *
     * And the geography does the rest. The best gear needs to be LIKED
     * somewhere developed, and being liked is exactly what a career of
     * piracy costs. Go outlaw and you can still arm yourself — never
     * well. */
    /* THE MASS DRIVER (2026-11-02, massdriver.js). A coil gun: a slug that
     * TRAVELS at 8 km/s on top of your own velocity, so you lead your
     * target; recoil off every shot; slugs in the hold as ammunition; a
     * little heat. Half of each hit is the static charge the coils leave on
     * the slug, which a shield catches, and half is the slug, which it does
     * not (Astra's ruling; `split` in splitDamage). No falloff — a slug
     * does not decay — and `range` is where the lead pip stops being worth
     * drawing, not where the slug stops. */
    massdriver: (function () {
      var g = laser('massdriver', 'Mass driver', 'photon', 'pulse',
                    7400, 2.2, 6.0, 30, 1.60, 25, 3, '#e8f0ff', [0.50, 0],
                    'Half of it the shield never sees. Lead them, mind the kick, and buy slugs by the tonne.');
      g.kinetic = true;
      g.restricted = true;          // Syndicate or navy only (stockAt)
      g.variety = 'kinetic';
      g.particle = 'slug';
      g.falloff = 0;
      g.split = 0.5;
      g.vsShield = 1; g.vsHull = 1;
      g.speed = 8;
      return g;
    })(),

    greyphint: greyGun(
      laser('greyphint', 'Bootleg intermittent laser', 'photon', 'intermittent',
            1105, 2.4, 2.4, 13, 1.00, 24, 8, '#d08a5c', [0, -100, 0, true],
            'Same thirteen points as the certified one. Runs twice as hot ' +
            'and sometimes just does not.'),
      { minCorrupt: 60, misfire: 0.06 }),

    greypipulse: greyGun(
      laser('greypipulse', 'Salvaged pion accelerator', 'pion', 'pulse',
            1870, 4.2, 4.0, 20, 0.40, 10, 11, '#9a7ab8', [0, -100, 0, true],
            'Twenty points off a wreck, at a bit over half list. It will ' +
            'cook you and it will let you down, and it is still twenty points.'),
      { minCorrupt: 60, misfire: 0.09 }),

    /* ---- SYNDICATE ISSUE --------------------------------------------------
     * Not the grey market. The grey market is what somebody bolts together
     * out of a wreck and sells to a stranger — same damage, worse heat, a
     * real chance it just does not fire. This is the opposite trade: the
     * genuine muon-tier accelerator, at muon-tier reliability, sold by
     * people who do not stock inventory they would be embarrassed to carry
     * themselves.
     *
     * What it costs is not heat or certainty, it is TRUST. The legitimate
     * path to a muon beam runs through a major faction's good opinion of
     * you (minStanding 40, see mubeam) — closed, in practice, to anyone
     * who has spent a career burning that goodwill. The Syndicate opens a
     * second path with the same ceiling: get far enough inside THEM
     * instead, at SYNDICATE_TRUST, and their quartermaster sells you the
     * same accelerator their own enforcement wing carries (see
     * SYNDICATE_GUN, below, and buildPatrols in generate.js). Two
     * reputations, one gun at the top of each.
     *
     * `syndicate: true` puts this on its own gate in stockAt: stocked only
     * at a port the Syndicate itself holds, checked against standing with
     * `outlaw` specifically rather than whoever happens to run the port
     * you are standing in. */
    syndbeam: syndicateGun(
      laser('syndbeam', 'Syndicate-issue beam accelerator', 'muon', 'beam',
            44000, 13.0, 9.0, 9, 0.16, 46, 45, '#c86bff', [0, -100],
            'The same gun the enforcement wing flies. Nobody asks where ' +
            'the serial numbers went.'),
      { minStanding: SYNDICATE_TRUST })
  };

  /* Ordinary catalogue item, minus the legitimate-standing gate `laser`
   * would otherwise set — stockAt's `syndicate` branch checks standing
   * with `outlaw` on its own terms, not the port's nominal minStanding. */
  function syndicateGun(item, opts) {
    item.syndicate = true;
    item.minStanding = opts.minStanding;
    return item;
  }

  /* Grey entries are ordinary catalogue items with two extra fields, added
   * after `laser` rather than threaded through its already-long signature.
   * `misfire` is read once, in fireGroup. */
  function greyGun(item, opts) {
    item.grey = true;
    item.minCorrupt = opts.minCorrupt;
    item.misfire = opts.misfire || 0;
    item.uncertified = true;      // what the yard and the FIT page print in amber
    return item;
  }

  /* Every id this game has ever shipped, kept alive as an alias so old
   * saves, old tests and every `s.gun === 'pulse'` in the codebase keep
   * meaning something. Aliases point AT the new objects rather than
   * copying them, so there is exactly one set of numbers per weapon.
   *
   * The mapping is by ROLE, not by name: the old Class 1/2/3 ladder was
   * emitter power, and power is still what the new tiers cost, so a
   * Class 2 owner wakes up holding the pion of the same delivery. */
  var LEGACY_GUN = {
    pulse: 'phpulse', beam: 'piint',
    c1pulse: 'phpulse', c1int: 'phint', c1beam: 'phbeam',
    c2pulse: 'pipulse', c2int: 'piint', c2beam: 'pibeam',
    c3pulse: 'mupulse', c3int: 'muint', c3beam: 'mubeam'
  };
  for (var _lg in LEGACY_GUN) GUNS[_lg] = GUNS[LEGACY_GUN[_lg]];

  /* The turret moved to a UTILITY slot. It is not a gun you aim — the file
   * header calls the hardpoints "fixed guns you aim with the nose", and
   * buyable disinterest is not that. */
  var TURRETS = {
    turret: { id: 'turret', name: 'Auto-turret', slot: 'utility', kind: 'turret',
              price: 5600, power: 2.6, mass: 3, unique: true,
              dmg: 4, range: 9, cooldown: 0.7, heat: 3, color: '#ffd36b',
              minDev: 0.40, minStanding: 0, minCrime: 0, grey: false,
              pitch: 'Buyable disinterest. Point the ship anywhere you like.' }
  };

  /* Two shields, and they are not interchangeable — buying the wrong one
   * for the job is a real mistake the outfitter will happily let you make.
   *
   * The energy shield is a BUCKET: forty points of capacity refilled at a
   * little over one a second. It shrugs off a laser hit, which delivers its
   * whole load in an instant, and it is useless in an atmosphere, where the
   * load never stops arriving.
   *
   * The heat shield is a PIPE: no capacity whatsoever, but it moves 130
   * units of heat a second out of the hull for as long as you need it to.
   * It does nothing at all about being shot. See Sim.updateHeating. */
  var MODULES = {
    /* `unique` because a second one does nothing. The regen tick reads one
     * shield, so stacking them would burn 2 MW and four tonnes for no
     * effect — a purchase that silently does nothing is the worst thing a
     * shop can sell you, and the fit check is the right place to say no. */
    /* THE SHROUD SUITE - not for sale anywhere; the end of a chain
     * (arcs.js) and the thing a sabotage run is built around. */
    shroud: { id: 'shroud', name: 'Shroud suite', slot: 'internal', kind: 'shroud',
              price: 0, power: 1.5, mass: 2, unique: true, unlisted: true,
              minDev: 0, minStanding: -100, minCrime: 0, grey: false,
              pitch: 'Not on any list. Neither are you, while it runs.' },
    ecm: { id: 'ecm', name: 'ECM jammer', slot: 'internal', kind: 'ecm',
           price: 6800, power: 2.5, mass: 2, unique: true,
           minDev: 0.5, minStanding: 0, minCrime: 0, grey: false,
           pitch: 'Makes a seeker doubt itself. Runs hot doing it. Shift+O switches it.' },
    shield: { id: 'shield', name: 'Shield generator', slot: 'internal',
              kind: 'shield', price: 4800, power: 2.0, mass: 4, unique: true,
              cap: 40, regen: 1.2, regenDelay: 6,
              minDev: 0.50, minStanding: 0, minCrime: 0, grey: false,
              pitch: 'Forty points of somebody else’s problem. Refills itself if you let it.' },
    /* Four jobs now, and each one was arrived at separately: re-entry,
     * sustained beam fire, fuel scooping, and keeping unstable ordnance
     * from cooking off.
     *
     * FOUR IS PROBABLY TOO MANY, and it was tempting to read that as the
     * systems agreeing with each other. The truer reading is that a module
     * which is correct in every build is not an upgrade, it is a tax, and
     * the slot it occupies has stopped being a slot.
     *
     * The plan's "heat shield has too many jobs" section carries the fix:
     * cap the throughput so this covers a hard entry OR a heavy beam and
     * not both at once, and make something described as ABLATIVE actually
     * ablate. Radiation, when it arrives, does not belong here at all — it
     * acts on crew and electronics rather than on hull temperature, and
     * wants shielding mass rather than a radiator. */
    /* ---- the transponder ------------------------------------------------
     * Astra: "There should be restricted systems which are only able to be
     * visited by ships which are carrying a special transponder. Penal
     * colonies and manufacturing hubs for warships would qualify."
     *
     * So this is not equipment in the sense the rest of this table is. It
     * does nothing to the ship at all — no gun, no field, no heat — and
     * everything to where the ship is ALLOWED. It sits in the catalogue
     * anyway, because the catalogue is where mass, power, price, a slot and
     * a standing gate already live, and the alternative was a bespoke flag
     * with its own shop, its own save and its own refusal.
     *
     * Barely any mass or draw, which is the joke: the most restrictive
     * object in the game is a box that answers a question. What gates it is
     * the standing, at the same 40 the Chernobyl drive wants — the navy
     * issues this to people it trusts with the address of a prison.
     *
     * NOT SOLD GREY. A forged transponder is a good idea for later and a
     * different item: it should be able to fail, and this one cannot. */
    transponder: { id: 'transponder', name: 'Restricted-space transponder',
                  slot: 'internal', kind: 'transponder', price: 24000,
                  power: 0.2, mass: 1, unique: true, uniqueGroup: 'transponder',
                  minDev: 0.70, minStanding: 40, minCrime: 0, grey: false,
                  pitch: 'Answers the challenge nobody civilian is supposed to hear. Where it lets you go is not a reward.' },

    /* ---- the habitation unit ---------------------------------------------
     * Astra: "Habitation Units that trade cargo space for ability to move
     * people?"
     *
     * That is the whole design in one sentence and it is the right one,
     * because it makes carrying people a DECISION about the hull rather
     * than a second kind of freight. A tonne of grain needs a hold; four
     * people need air, water, somewhere to sleep and somewhere to be sick,
     * and the eight tonnes of hold this eats is that plumbing. Cargo you
     * can always take. Passengers you have to have built for.
     *
     * NO HAB, NO PASSAGE — Astra's call, and it is what gives the fitting
     * teeth: without one the passage contracts do not merely fail, they
     * are not offered, because a board does not advertise berths to a ship
     * that has none. It is the first fitting in the catalogue that changes
     * what WORK you are shown rather than what you can survive.
     *
     * Not unique. Internal slots are the scarce thing (2-5 by hull), so a
     * mule can be a small liner if its owner is willing to give up half a
     * hold for it, and that trade is the interesting part. */
    habunit: { id: 'habunit', name: 'Habitation unit', slot: 'internal',
               kind: 'hab', price: 14500, power: 0.9, mass: 4,
               seats: 4, hold: 8,
               minDev: 0.30, minStanding: -100, minCrime: 0, grey: false,
               pitch: 'Four berths, a galley and a scrubber. Eight tonnes of hold becomes four people who expect to arrive.' },

    /* ---- and the one nobody sells ----------------------------------------
     * The issued transponder above has always had a note on it: "a forged
     * transponder is a good idea for later and a different item: it should
     * be able to fail, and this one cannot." This is that item, and it is
     * the Syndicate chain's reward the way the issued one is the navy's.
     *
     * UNLISTED. It is not stocked anywhere at any price, because the whole
     * of what it is worth is that you cannot buy it. `unlisted` keeps it
     * out of every shelf rather than relying on a development gate nobody
     * could reach.
     *
     * AND IT FAILS DETERMINISTICALLY, which is the design decision here. A
     * dice roll at the moment of jumping would be a jump that sometimes
     * kills you for no reason you could have known; hashing the answer off
     * the STAR and the ship's registration makes it a fact about a place
     * instead. Your papers are good at Coldwater and they are not good at
     * Ardent, they are consistently not good at Ardent, and you can be told
     * so before you commit. That turns a gamble into a piece of geography,
     * which is what this game does with everything else. */
    forgedtransponder: { id: 'forgedtransponder', name: 'Forged transponder',
                  slot: 'internal', kind: 'transponder', price: 0,
                  power: 0.2, mass: 1, unique: true, forged: true, unlisted: true,
                  uniqueGroup: 'transponder',
                  minDev: 0, minStanding: -100, minCrime: 0, grey: false,
                  pitch: 'Answers the challenge in somebody else\'s name. Not every challenger is satisfied.' },

    heatshield: { id: 'heatshield', name: 'Ablative heat shield', slot: 'internal',
                  kind: 'heatshield', price: 3600, power: 0.8, mass: 3,
                  unique: true, shed: 130,
                  minDev: 0.35, minStanding: -100, minCrime: 0, grey: false,
                  pitch: 'Rated for atmospheric entry. Increasingly popular with beam crews.' },

    /* ---- radiation filters (2026-12-16, stellar.js) ----------------------
     * Astra: "we either need UV-C/B and UV-A/Blue light filters, and hard
     * X-ray/gamma ray filter." Three filters, in two places:
     *
     *   THE CANOPY, one utility slot, one group. The UV-C/B coat is clear
     *   glass that stops the burning end; the photochromic canopy is that
     *   coat with a UV-A/blue layer on top that darkens with the light.
     *   Photochromic glass is ACTIVATED by ultraviolet and stops it as a
     *   matter of course, so the second carries the first - and a small
     *   hull with two utility slots does not have to give both of them to
     *   glass.
     *
     *   THE CREW SPACES, an internal slot: a high-Z laminate round the
     *   cockpit and the cabins. Heavy, because that is what stopping gamma
     *   costs. Takes most of a storm's secondaries too, never all.
     *
     * `filters` is what stellar.js reads, through ship.filters (syncLegacy
     * unions them). The cuts themselves are Stellar.FILTER_CUT. None of the
     * three is correct in every build: a trade run round yellow stars never
     * needs them, and the frontier's magnetars and blue giants always do. */
    uvcoat: { id: 'uvcoat', name: 'UV-C/B canopy coat', slot: 'utility',
              kind: 'filter', filters: ['uvbc'], price: 1400, power: 0, mass: 0.2,
              uniqueGroup: 'canopy',
              minDev: 0.20, minStanding: -100, minCrime: 0, grey: false,
              pitch: 'Clear to the eye, opaque to the part of starlight that burns. Ninety-nine in a hundred.' },
    photochromic: { id: 'photochromic', name: 'Photochromic canopy', slot: 'utility',
                    kind: 'filter', filters: ['uvbc', 'blue'], price: 4600, power: 0.1, mass: 0.4,
                    uniqueGroup: 'canopy',
                    minDev: 0.35, minStanding: -100, minCrime: 0, grey: false,
                    pitch: 'The UV-C/B coat, with a UV-A/blue layer that darkens as the glare rises. Fly a blue giant by eye.' },
    hardlaminate: { id: 'hardlaminate', name: 'Hard X-ray/gamma laminate', slot: 'internal',
                    kind: 'filter', filters: ['hard'], price: 11800, power: 0, mass: 6,
                    unique: true,
                    minDev: 0.45, minStanding: -100, minCrime: 0, grey: false,
                    pitch: 'High-Z sheet round the crew spaces. Stops most of the hard stuff and some of a storm. Not all of either. Shift+` shows you what it is stopping.' },

    /* ---- heat sinks -----------------------------------------------------
     * A rack, not a slot each: individually-slotted consumables would eat
     * the whole utility budget and turn the decision into "sinks or a
     * scoop" rather than "how many sinks".
     *
     * A live sink banks SINK_BANK units of already-stored heat on the spot,
     * then takes SINK_FRACTION of everything generated until its capacity
     * fills or its timer runs out. The fraction is the design: at 100% the
     * heat clock stops and this is a panic button you mash when the warning
     * light comes on; at 65% the clock merely slows, so a sink EXTENDS a
     * window rather than suspending one, and firing one off while already
     * cooking will not save you. It is a thing you spend before the
     * shooting starts. */
    sinklauncher: { id: 'sinklauncher', name: 'Heat sink launcher', slot: 'utility',
                    kind: 'sinkrack', price: 4800, power: 1.2, mass: 2,
                    unique: true, rack: 3,
                    minDev: 0.55, minStanding: 0, minCrime: 0, grey: false,
                    pitch: 'Three chances to fire for longer than your hull agrees with. J fires one.' },

    /* COUNTERMEASURES (2026-10-18) - see DECOY, below the missiles. */
    decoylauncher: { id: 'decoylauncher', name: 'Decoy launcher', slot: 'utility',
                     kind: 'decoyrack', price: 2600, power: 0.4, mass: 1,
                     unique: true, rack: 12,
                     minDev: 0.35, minStanding: -100, minCrime: 0, grey: false,
                     pitch: 'Twelve hot little lies, fired aft. Best told at the last second. O fires one.' },

    /* ---- scanners ---------------------------------------------------------
     * Two tiers of one question — how much fight is left in that ship — and
     * what separates them is PRECISION, not access.
     *
     * The cheap one gives you a bar. That is enough to answer "is this one
     * nearly dead", which is the question you have mid-fight, and it is not
     * enough to answer "can I break it before its escort arrives", which is
     * the question you have before you start one. So the expensive one buys
     * PLANNING rather than sight, and a pilot who never upgrades is not shut
     * out of anything — they are reading a gauge instead of a figure, which
     * is how most instruments in this cockpit already work.
     *
     * Both are `uniqueGroup: 'scanner'` because they answer the same
     * question: carrying both is two utility slots spent to learn one thing,
     * and the fit check should say so rather than take the money. */
    hullscan: { id: 'hullscan', name: 'Hull scanner', slot: 'utility',
                kind: 'scanner', scan: 1, price: 2200, power: 0.6, mass: 1,
                uniqueGroup: 'scanner',
                minDev: 0.30, minStanding: -100, minCrime: 0, grey: false,
                pitch: 'Tells you how badly they are hurt. Not how much they can take.' },
    combatscan: { id: 'combatscan', name: 'Combat scanner', slot: 'utility',
                  kind: 'scanner', scan: 2, price: 9500, power: 1.8, mass: 2,
                  uniqueGroup: 'scanner',
                  minDev: 0.60, minStanding: 0, minCrime: 0, grey: false,
                  pitch: 'Hull and shields, in numbers. Knowing is most of winning.' },
    /* THE THIRD RUNG. Astra: "a Combat Analyzer which shows shield, hull
     * and weapons status for targeted ships. Using the thing isn't a
     * hostile action, unless you fire upon them."
     *
     * The first two rungs already existed as the hull and combat scanners
     * — a fraction, then the numbers. What neither could say is what the
     * other ship would DO to you, and that is the one fact worth the most
     * before a robbery or a fight: a shuttle carries nothing, a trader a
     * gun that is meant to cost you time rather than win, a Syndicate
     * patrol a beam nearly three times a cutter's. See npcArmament.
     *
     * LOOKING IS NOT SHOOTING, and that is not a rule written here — it is
     * the absence of one. scanShip reads the spec and touches nothing that
     * any ship reacts to; what makes a contact hostile is fire, a demand,
     * or a bounty, none of which a scan is. The pitch says so out loud
     * because a player who has just bought the priciest instrument on the
     * board deserves to know it will not start anything. */
    combatanalyser: { id: 'combatanalyser', name: 'Combat analyser', slot: 'utility',
                      kind: 'scanner', scan: 3, price: 21000, power: 2.6, mass: 3,
                      uniqueGroup: 'scanner',
                      minDev: 0.70, minStanding: 10, minCrime: 0, grey: false,
                      pitch: 'Hull, shields, and what they would point at you. Looking is not shooting.' },

    /* ---- the trade analyser ---------------------------------------------
     * Astra: "a trade analyzer component which we can buy. The purpose of
     * it is to identify what in a system there are shortages of, and what
     * there is an excess of."
     *
     * An instrument, not a database: it reads the same market model every
     * port reads (Economy.systemAnalysis) and sorts it, so it cannot tell
     * you anything a port would not — it can only tell you all of them at
     * once, from orbit, which is the whole of what you are paying for. A
     * utility slot, like the scanners, because it is a receiver listening
     * to the system's markets and that is where the receivers go. */
    /* RENAMED 2026-11-03, the id kept. Astra asked for a second, cheaper
     * instrument and called THAT one the trade analyser ("add a trade
     * analyzer as a buyable upgrade, 1000 cr"), so the word goes to the
     * thing she named with it, and this one is called for what it does:
     * it surveys every market under the star at once. The id stays
     * `tradescan` because saves, start kits and yard fits store ids, and
     * a renamed id would quietly strip it off every ship that has one.
     * hasTradeAnalyser keeps its name for the same reason — it asks about
     * this fitting (kind 'analyser'), and the new one is kind 'portanalyser'
     * precisely so the TRADE page cannot mistake one for the other. */
    tradescan: { id: 'tradescan', name: 'Market survey array', slot: 'utility',
                 kind: 'analyser', price: 7800, power: 0.9, mass: 1,
                 unique: true,
                 minDev: 0.45, minStanding: -100, minCrime: 0, grey: false,
                 pitch: 'Every warehouse in the system, sorted by who is desperate.' },

    /* ---- the trade analyser (2026-11-03) ---------------------------------
     * Astra: "add a trade analyzer as a buyable upgrade, 1000 cr, shows the
     * graph of how every commodity buys and sells at that port, and what
     * the average price is, your break-even price when factoring fuel in".
     *
     * DEPTH WHERE THE SURVEY ARRAY HAS BREADTH. The array reads every port
     * under the star and sorts them; this reads ONE port — the one you are
     * clamped to, or in flight the one you have locked — and gives you its
     * month: every good it trades, drawn, with both averages, the break-even
     * against your locked trip, and the last reports from other systems.
     * Same market model, same numbers, a different question. That is why
     * the two coexist and why this one is a seventh of the price: it is a
     * display for figures a port already publishes, not a receiver.
     *
     * A utility slot like every other instrument, light and nearly free on
     * the reactor (a screen and a datalink), sold at every yard and outfitter
     * that sells anything (`minDev: 0`) because a first-career trader is
     * the one who needs it most. The Talon has two utility slots and her
     * cargo scoop takes one, so it fits the hard start's Talon in the
     * other — but the normal trade start has put the survey array there,
     * so on that ship it costs you the array or the scoop, and canFit says
     * so in words.
     * The public terminal on a station's concourse draws the same screen
     * without it (tradeanalyser.js), less the break-even: a terminal does
     * not know where your ship is going. */
    portanalyser: { id: 'portanalyser', name: 'Trade analyser', slot: 'utility',
                    kind: 'portanalyser', price: 1000, power: 0.3, mass: 0.5,
                    unique: true,
                    minDev: 0, minStanding: -100, minCrime: 0, grey: false,
                    pitch: 'One port, its month on a graph, and what a run costs you in fuel.' },

    /* ---- survey instruments (mining rung 1, 2026-10-16; graded 2026-10-21)
     * Astra: "scan planet for minerals and mining", and then: "a grade 1
     * scanner tells you where low grade minerals are, and grade 2 will tell
     * you where fissiles are, and a grade 3 tells you where precious metals
     * are." So the ladder is WHAT you can see, not only how precisely:
     *   1  ores, water ice, hydrogen - reflectance, the cheap look;
     *   2  + fissiles - a gamma spectrometer, and they give themselves away;
     *   3  + rare metals, and the tonnage - the deep array.
     * See survey.js CLASS. All three map the same swath - coverage is your
     * orbit's work, not the instrument's. A utility slot, like every other
     * receiver, and one group: carrying two is a slot spent to learn less. */
    surveyscan: { id: 'surveyscan', name: 'Survey scanner', slot: 'utility',
                  kind: 'survey', survey: 1, price: 6400, power: 0.8, mass: 1,
                  uniqueGroup: 'survey',
                  minDev: 0.25, minStanding: -100, minCrime: 0, grey: false,
                  pitch: 'Grade 1. Ore, ice and hydrogen, poor or rich. Blind to anything rarer.' },
    gammasurvey: { id: 'gammasurvey', name: 'Gamma survey spectrometer', slot: 'utility',
                   kind: 'survey', survey: 2, price: 13800, power: 1.4, mass: 2,
                   uniqueGroup: 'survey',
                   minDev: 0.40, minStanding: -100, minCrime: 0, grey: false,
                   pitch: 'Grade 2. Adds the fissiles - they give themselves away.' },
    deepsurvey: { id: 'deepsurvey', name: 'Deep survey array', slot: 'utility',
                  kind: 'survey', survey: 3, price: 23500, power: 6.0, mass: 3,
                  uniqueGroup: 'survey',
                  minDev: 0.55, minStanding: 0, minCrime: 0, grey: false,
                  pitch: 'Grade 3. Rare metals too, and the tonnage. The Guild pays for numbers.' },
    /* THE SHIELDED DEEP ARRAY (2026-11-11). The Guild's chain reward, and
     * the only grade-4 instrument in the game. Two things the civilian
     * array cannot do: it reads a quarter deeper, and its own housing is
     * quiet, so mapping somebody's ground does not announce that
     * somebody is mapping it.
     *
     * NOT FOR SALE AT ANY PRICE, by the same unlisted flag the forged
     * transponder uses: a shelf that listed it with a reason would be
     * advertising the Guild's chain to somebody who has not run it. The
     * price is kept for the trade-in and the insurance line. */
    shieldsurvey: { id: 'shieldsurvey', name: 'Shielded deep array', slot: 'utility',
                    kind: 'survey', survey: 4, quiet: true, price: 96000, power: 7.0, mass: 4,
                    uniqueGroup: 'survey', unlisted: true,
                    minDev: 0, minStanding: -100, minCrime: 0, grey: false,
                    pitch: 'Grade 4, and the only one that subtracts your own hull\'s field before it reads the ground. Guild issue; not sold.' },
    /* THE MAGNETOMETER (2026-11-10, Astra: "a magnetic field mapping
     * function on the planetary scanner"; separate instrument, her answer).
     * Reads a world's magnetic field - the planet's own dipole and the
     * ore bodies' local anomalies - along the same ground track a survey
     * scanner maps, in a coverage of its own. A utility slot; it fits
     * beside a survey scanner (different group) - two readings, two slots.
     * Every hull has a plain one built in, for its shield (Astra, 2026-12-24);
     * that one draws the near field lines (fieldlines.js SIGHT) and does none
     * of the rest, so magLevel still counts only what is bolted on. */
    magnetometer: { id: 'magnetometer', name: 'Magnetometer', slot: 'utility',
                    kind: 'magnet', magnet: 1, price: 4200, power: 0.6, mass: 1,
                    uniqueGroup: 'magnet',
                    minDev: 0.20, minStanding: -100, minCrime: 0, grey: false,
                    pitch: 'Maps a world\'s field, its poles and the anomalies over ore. Field lines (Shift+V) system-wide, with arrows and figures.' },

    /* FTL RADIOS (2026-12-24). Astra's design: a module that gives higher
     * end ships, the ones meant for active fleet management, a more powerful
     * FTL radio, much as a better model of slipspace drive changes the range
     * and time of transit. Every hull has a set in her radio room and it reaches every
     * star; these are quicker. `speed` divides the time a message takes to
     * another star (radio.js shipLag). Measured on kawartha, there and back
     * to one of your own ships: 5.3 ly (the median nearest neighbour) 9.7 s
     * built in, 3.9 s, 2 s; 62 ly (half the map) 38 s, 15 s, 4.8 s; right
     * across it 80 s, 32 s, 10 s. Nothing is under 2 s, which is what a
     * ship under your own star takes on any set.
     *
     * FOR SHIPS WITH A STAFF: `minSize` is the hull they are built for, and
     * canFit says so. A utility slot, a real draw and a real weight, so on a
     * medium hull it is an instrument given up. */
    fleetradio: { id: 'fleetradio', name: 'Fleet FTL set', slot: 'utility',
                  kind: 'ftlradio', speed: 2.5, minSize: 'M', price: 18500, power: 2.0, mass: 3,
                  uniqueGroup: 'ftlradio',
                  minDev: 0.45, minStanding: -100, minCrime: 0, grey: false,
                  pitch: 'Orders to your ships at other stars arrive in under half the time. Medium hulls and up.' },
    commandradio: { id: 'commandradio', name: 'Command FTL array', slot: 'utility',
                    kind: 'ftlradio', speed: 8, minSize: 'L', price: 64000, power: 5.0, mass: 8,
                    uniqueGroup: 'ftlradio',
                    minDev: 0.60, minStanding: 0, minCrime: 0, grey: false,
                    pitch: 'Eight times the speed of the set she was built with. A flagship\'s radio: large hulls and up.' },

    /* GRAVIMETERS (2026-11-12). The one instrument that does not care how
     * much rock is in the way: a spectrometer reads the surface, a
     * gravimeter weighs everything under it. So this is how you find ore
     * that no survey grade can see - and how you learn it is forty
     * kilometres down and nobody is getting it. Own slot, own group; the
     * tier buys RESOLUTION (Gravity.RES): how fine the slice is, whether
     * two neighbouring bodies come apart, and how tightly the depth is
     * pinned. Grade 1 tells you a hemisphere has something heavy in it. */
    /* THE TOP TWO RUNGS ARE HUNGRY (2026-11-13). Grades 1 and 2 are
     * instruments a courier can hang off her bus. Grades 3 and 4 are a
     * cold baseline and a cloud of falling atoms, and they draw like it -
     * about three times what they used to, so that fitting one is a
     * decision rather than a formality. Before this, nothing but the slot
     * count limited a utility loadout: a Wren Shuttle had the power for
     * every instrument in the catalogue at once. */
    gravI:   { id: 'gravI', name: 'Gravimeter', slot: 'utility',
               kind: 'gravity', gravity: 1, price: 5200, power: 0.6, mass: 1,
               uniqueGroup: 'gravity',
               minDev: 0.20, minStanding: -100, minCrime: 0, grey: false,
               pitch: 'Grade 1. A planar slice through a world\'s mass. Coarse: it finds the weight, not the lump.' },
    gravII:  { id: 'gravII', name: 'Gravity gradiometer', slot: 'utility',
               kind: 'gravity', gravity: 2, price: 12400, power: 0.9, mass: 2,
               uniqueGroup: 'gravity',
               minDev: 0.35, minStanding: -100, minCrime: 0, grey: false,
               pitch: 'Grade 2. Reads the field\'s gradient across a baseline, and names the depth band.' },
    gravIII: { id: 'gravIII', name: 'Cryogenic gradiometer', slot: 'utility',
               kind: 'gravity', gravity: 3, price: 27000, power: 4.0, mass: 3,
               uniqueGroup: 'gravity',
               minDev: 0.50, minStanding: 0, minCrime: 0, grey: false,
               pitch: 'Grade 3. Cold baseline. Separates two bodies lying together, and gives depth to a kilometre.' },
    gravIV:  { id: 'gravIV', name: 'Atom interferometer', slot: 'utility',
               kind: 'gravity', gravity: 4, price: 58000, power: 6.0, mass: 4,
               uniqueGroup: 'gravity',
               minDev: 0.65, minStanding: 0, minCrime: 0, grey: false,
               pitch: 'Grade 4. Cold atoms in free fall. Reads a body dense for its size - the sign of the rare metals.' },

    /* WEATHER SOUNDERS (2026-11-22, met data slice 2). Astra wants the
     * climate "saleable to the planners of prospective stations", gathered
     * by "a sounder plus buoys". This is the sounder: a passive instrument
     * looking down at the air from orbit, recording each place it passes
     * over in the season it is passing in - and a climate is a year, so a
     * record is worth what it spans of one, not only how much ground it
     * covers (Survey.metSpan). Own slot group. The tier buys what it reads
     * and how much it sees at once:
     *   1  the cloud and the rain, a narrow strip;
     *   2  and the storms, a survey scanner's strip;
     *   3  and from high up: a limb sounder reads the air edgewise past
     *      the horizon, so a wider strip and from twice as far out. */
    metI:   { id: 'metI', name: 'Weather radiometer', slot: 'utility',
              kind: 'sounder', sounder: 1, price: 3800, power: 0.5, mass: 1,
              uniqueGroup: 'sounder',
              minDev: 0.20, minStanding: -100, minCrime: 0, grey: false,
              pitch: 'Grade 1. Reads the cloud and the rain under you, season by season. Narrow strip.' },
    metII:  { id: 'metII', name: 'Atmospheric sounder', slot: 'utility',
              kind: 'sounder', sounder: 2, price: 9600, power: 0.9, mass: 2,
              uniqueGroup: 'sounder',
              minDev: 0.35, minStanding: -100, minCrime: 0, grey: false,
              pitch: 'Grade 2. Profiles the air column: the rain, and where the storms breed.' },
    metIII: { id: 'metIII', name: 'Limb sounder array', slot: 'utility',
              kind: 'sounder', sounder: 3, price: 21000, power: 2.5, mass: 3,
              uniqueGroup: 'sounder',
              minDev: 0.50, minStanding: 0, minCrime: 0, grey: false,
              pitch: 'Grade 3. Reads the air edgewise past the horizon: a wide strip, from twice as high.' },

    /* GAS SKIMMER INTAKE (mining rung 3). Takes hydrogen out of a giant's
     * air as you fly through it - a RAM SCOOP on the nose, a mouth about
     * forty metres across, so the flow is density x speed x 1,500 m^2 x how
     * squarely the nose meets the air (Astra, 2026-10-18: face first). It
     * does nothing about the heat; that is what the heat shield is for. */
    skimmer: { id: 'skimmer', name: 'Gas skimmer intake', slot: 'utility',
               kind: 'skimmer', price: 7800, power: 1.5, mass: 2,
               unique: true,
               minDev: 0.2, minStanding: -100, minCrime: 0, grey: false,
               pitch: 'A ram scoop. Point the nose into the top of a giant and the hold fills. Fly it lower and so does the coroner.' },

    /* ---- the cargo scoop --------------------------------------------------
     * Picking cargo up used to be a property of having a hold, which made
     * jettison reversible and therefore meaningless — you threw a crate out
     * and the ship inhaled it again on the way past. Catching is now a
     * fitting, and that one change gives three separate systems a spine:
     * throwing cargo overboard to outrun somebody is a decision you cannot
     * take back, a freighter dumping its hold in front of you is only worth
     * robbing if you brought the equipment, and a debris field is something
     * you have to have prepared for rather than something you drive through.
     *
     * Cheap, and stocked at `minDev: 0` so the poorest frontier pad has one.
     * This is a gate, not a paywall — a pilot who cannot afford 1,400 cr has
     * larger problems than salvage.
     *
     * FITTED ON A NEW SHIP, deliberately. Learning the rule by watching your
     * own cargo drift away is a bad first lesson; learning it by selling the
     * scoop because you wanted the slot for a scanner is a good one. See
     * migrateFit, which is also why selling it sticks: the scoop lives in
     * the fit map like everything else, and the fit map is what is saved.
     *
     * Nothing whatsoever to do with the FUEL scoop, which is one of the heat
     * shield's four jobs and is about skimming a gas giant rather than
     * catching a crate.
     *
     * ZERO POWER DRAW, and that is a decision rather than an oversight. A
     * scanner and a shield are things a hull runs continuously; a scoop is a
     * hatch, a clamp and a short conveyor that do work for a few seconds a
     * day. Billing it a permanent 0.4 MW taxed every build in the game for a
     * fitting that is idle almost always — and this file already argues, at
     * the heat shield, that a module which is correct in every build is not
     * an upgrade but a tax. The first draft did charge it, and the suite
     * said so immediately: four separate measured budget facts moved,
     * including the one where an oversized anchor stops fitting a Talon.
     *
     * Its price is a tonne of mass and a UTILITY SLOT, which on a Talon
     * means the scoop is competing with the turret, the sink launcher and
     * both scanners for one of two. That is a real decision and it is the
     * one worth having. */
    cargoscoop: { id: 'cargoscoop', name: 'Cargo scoop', slot: 'utility',
                  kind: 'scoop', price: 1400, power: 0, mass: 1,
                  unique: true,
                  minDev: 0, minStanding: -100, minCrime: 0, grey: false,
                  pitch: 'Catches whatever you can fly gently enough to catch.' },
    /* THE GRAV-DRIVE (Astra, 2026-12-12: "Build into the game a grav-drive
     * to make the force of N-bodies directly adjacent to you higher so you
     * can land on them. It is a Sci-Fi game"). A belt rock pulls at a
     * millionth of a g: nothing sets down on one, so nothing could plant a
     * drone on one. This makes the rock beside you pull like a small moon
     * and brakes you onto it (sim.js stepGravDrive). It has no physics to
     * answer to and does not pretend to; what it has is a reach, a pull and
     * a settle speed, and a refusal in words for everything it will not
     * hold. A utility slot and a megawatt and a half: a miner gives up an
     * instrument for it, which is the only cost that makes it a choice. */
    gravdrive: { id: 'gravdrive', name: 'Grav-drive', slot: 'utility',
                 kind: 'gravdrive', price: 6200, power: 1.5, mass: 3, unique: true,
                 minDev: 0.35, minStanding: 0, minCrime: 0, grey: false,
                 pitch: 'Makes the rock beside you heavy enough to stand on. Gear down first.' },

    /* ---- reactors -------------------------------------------------------
     * The answer to "my hull will not run this gun", and the module that
     * finally makes the MASS budget matter. Until these existed, power was
     * the binding constraint in every single build and fitMass was close to
     * decorative; a reactor buys megawatts with tonnes and an internal
     * slot, which is precisely the trade that turns two budgets into one
     * decision.
     *
     * One reactor, of any tier — `uniqueGroup` rather than `unique`,
     * because the tiers are three items and stacking a Mk I under a Mk III
     * is not a build, it is an accounting error. */
    reactor1: { id: 'reactor1', name: 'Auxiliary reactor Mk I', slot: 'internal',
                kind: 'reactor', price: 6000, power: 0, mass: 5,
                powerBonus: 2.5, uniqueGroup: 'reactor',
                minDev: 0.45, minStanding: 0, minCrime: 0, grey: false,
                pitch: 'Two and a half more megawatts. Five tonnes. Your call.' },
    reactor2: { id: 'reactor2', name: 'Auxiliary reactor Mk II', slot: 'internal',
                kind: 'reactor', price: 18000, power: 0, mass: 9,
                powerBonus: 5.0, uniqueGroup: 'reactor',
                minDev: 0.65, minStanding: 10, minCrime: 0, grey: false,
                pitch: 'The upgrade most pilots make twice: once too late, once correctly.' },
    reactor3: { id: 'reactor3', name: 'Auxiliary reactor Mk III', slot: 'internal',
                kind: 'reactor', price: 46000, power: 0, mass: 14,
                powerBonus: 9.0, uniqueGroup: 'reactor',
                minDev: 0.80, minStanding: 25, minCrime: 0, grey: false,
                pitch: 'Fourteen tonnes of yes. Check your fit tonnage before you sign.' }
  };

  var MISSILES = {
    /* GUIDANCE (2026-11-23, Astra: "The hawk missile is heat seeker, one
     * of these is a semi-active radar homing missile, and one is a dumbfire
     * missile"; the Osprey, by her choice, an active radar homer). `guide`
     * says what the seeker follows, and so what beats it (updateMissiles,
     * spawnDecoy, updateCountermeasures):
     *   ir    heat. Fire and forget; hot decoys and isotope dumps lure it.
     *   sarh  your radar's reflection off the target. Decoys and flares mean
     *         nothing to it, but your ship must hold the lock with the
     *         target within SARH_CONE of the nose until it hits; drop
     *         either and it goes blind.
     *   arh   its own radar. Fire and forget, and decoys mean nothing to it;
     *         ECM, point defence and out-turning it are what is left.
     *   none  no seeker. It fires with no lock, flies straight off the nose,
     *         and nothing can fool it, because there is nothing to fool.
     *         It goes off on any ship it passes within its fuse of. */
    hawk: { id: 'hawk', name: 'Hawk seeker', price: 420, rack: 8, guide: 'ir',
            dmg: 42, accel: 0.09, life: 60, fuse: 0.09, speed0: 0.15, track: 0.05,
            pitch: 'Fire and forget. Mostly forget.' },
    /* The dumbfire. Cheapest, biggest rack, hits hardest for its money and
     * burns fastest - and goes exactly where the nose was pointing. */
    starling: { id: 'starling', name: 'Starling rocket', price: 160, rack: 16, guide: 'none',
                dmg: 48, accel: 0.16, life: 22, fuse: 0.11, speed0: 0.20,
                pitch: 'Point it. That is the whole manual.' },
    /* Semi-active radar: a better seeker than the Hawk's and blind to decoys,
     * for as long as you keep it lit. */
    goshawk: { id: 'goshawk', name: 'Goshawk radar seeker', price: 780, rack: 6, guide: 'sarh',
               dmg: 50, accel: 0.10, life: 75, fuse: 0.09, speed0: 0.15, track: 0.09, minDev: 0.40,
               pitch: 'Keep them on your nose, or lose them.' },
    /* Active radar: the Goshawk's eyes in its own head. */
    osprey: { id: 'osprey', name: 'Osprey active seeker', price: 1650, rack: 4, guide: 'arh',
              dmg: 60, accel: 0.12, life: 80, fuse: 0.09, speed0: 0.16, track: 0.08, minDev: 0.65,
              pitch: 'It brought its own radar. You can leave.' },

    /* The reason anyone pays 420 credits for a Hawk.
     *
     * A fifth of the price, a bigger crate, two thirds of the punch and a
     * seeker that gives up if the target turns hard — all of which is a
     * legitimate purchase in volume, which is the point. What you are
     * actually buying is the cook-off risk below. */
    bootleg: { id: 'bootleg', name: 'Bootleg seeker', price: 200, rack: 14, guide: 'ir',
               dmg: 28, accel: 0.065, life: 38, fuse: 0.11, speed0: 0.13, track: 0.022,
               grey: true, minCorrupt: 60, uncertified: true,
               pitch: 'Sold by the crate, no questions, no paperwork and ' +
                      'no guarantee it leaves the rail.' },

    /* ROCK TORPEDOES (mining.js). A small nuclear charge on a dumb motor:
     * no seeker, no lock, 200 m/s down the nose, and 6-14 chunks off
     * whatever rock it meets. Only two people sell them. The Mining Guild,
     * at its halls (mining-head ports), with a serial it logs - half back
     * for one you destroyed for safety. The Syndicate, anywhere it is the
     * landlord or the law can be bought, with no serial and no refund, and
     * contraband everywhere you carry it. Either kind aboard on the way IN
     * to a station is an offence: they go out to the belt, never home. */
    rocktorp: { id: 'rocktorp', name: 'Guild rock torpedo', price: 2500, rack: 4,
                torpedo: true, guildOnly: true,
                pitch: 'Serial-numbered. Take it out, set it off, bring back the log - not the torpedo.' },
    syndtorp: { id: 'syndtorp', name: 'Unregistered rock charge', price: 1600, rack: 4,
                torpedo: true, grey: true, minCorrupt: 60, contraband: true,
                pitch: 'Same yield, no serial. Nobody refunds what nobody logged.' }
  };

  /* Who sells which torpedo here, if anyone. */
  function torpedoSoldAt(G, port, m) {
    if (!port || !m || !m.torpedo) return false;
    if (m.guildOnly) return !!(port.market && (port.market.role || port.market.roleId) === 'mining');
    var sys = G.sys;
    if ((port.faction || '') === 'outlaw') return true;
    var crime = effectiveCrime(G, sys);
    var corrupt = effectiveCorruption(G, (sys && sys.corruption !== undefined) ? sys.corruption : crime);
    return corrupt >= (m.minCorrupt || 0);
  }

  /* Is this certified seeker on the shelf here? Development gates the better
   * seekers as it gates equipment (the Goshawk 0.40, the Osprey 0.65), and a
   * fleet carrier waives it as it does for equipment. Grey ordnance and
   * torpedoes keep their own rules (stockAt, torpedoSoldAt). */
  function missileSoldAt(G, port, m) {
    if (!port || !m) return false;
    if (m.torpedo) return torpedoSoldAt(G, port, m);
    if (m.grey) return false;
    return fleetPort(port) || effectiveDev(G, port) >= (m.minDev || 0);
  }

  /* What a guidance type is beaten by, for the yard and the HUD. */
  var GUIDE_WORDS = {
    ir: 'heat seeker · decoys lure it',
    sarh: 'radar · keep lock, nose within 60°',
    arh: 'active radar · ignores decoys',
    none: 'unguided · no lock needed'
  };

  /* Torpedoes aboard, by kind. */
  function torpedoesAboard(ship) {
    var racks = racksOf(ship), out = { guild: 0, synd: 0, total: 0 };
    for (var k in racks) {
      var m = MISSILES[k];
      if (!m || !m.torpedo || !(racks[k].n > 0)) continue;
      if (m.grey) out.synd += racks[k].n; else out.guild += racks[k].n;
      out.total += racks[k].n;
    }
    return out;
  }

  /* Is the ship heading IN to a station? Closing on the nearest port and
   * within a day's coast of it. Guild torpedoes are legal going out. */
  function inboundToPort(G, t) {
    var Mn = global.Mining, s = G.ship;
    if (!Mn || !G.sys) return false;
    if (s.docked) return true;
    var np = Mn.nearestPort(G.sys, s.pos, t);
    if (!np) return false;
    var rel = V.sub(s.pos, np.pos), d = V.len(rel);
    var closing = d > 1e-9 ? -V.dot(rel, V.sub(s.vel, np.vel)) / d : 0;
    return np.dist < 20000 && closing > 0.02;
  }

  /* The search, for torpedoes: Syndicate charges always, Guild ones on the
   * way in. Seized, and fined about their price again each. Returns what
   * was found, or null. */
  var TORP_FINE = 2600;
  function torpedoSearch(G, fac, t, hooks, who) {
    var s = G.ship, tor = torpedoesAboard(s);
    if (!tor.total) return null;
    var inbound = inboundToPort(G, t);
    var seize = tor.synd + (inbound ? tor.guild : 0);
    if (!seize) return null;
    var racks = racksOf(s);
    ['syndtorp', 'rocktorp'].forEach(function (k) {
      if (!racks[k]) return;
      if (k === 'syndtorp' || inbound) delete racks[k];
    });
    syncRacks(s);
    var fine = seize * TORP_FINE;
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + fine;
    if (global.Missions) global.Missions.bumpStanding(G, fac, STANDING_HIT[2] || -8);
    if (hooks && hooks.say) {
      hooks.say((who || 'Customs') + ': ' + seize + ' rock torpedo' + (seize === 1 ? '' : 'es') +
                ' aboard' + (tor.synd ? ', unregistered' : ', inbound to a station') +
                ' - seized, fined ' + fine + ' cr', 8);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return { seized: seize, fine: fine };
  }

  /* ---- RACKS, PLURAL ------------------------------------------------------
   * Astra: N racks off the MISSILES table, both firable, selectable in the
   * yard.
   *
   * What was here before was one counter and one type id, which meant the
   * choice between a certified Hawk and a crate of bootlegs was made at the
   * shop and could not be revisited in flight: to carry both you had to sell
   * one. The interesting decision - "this one is worth a Hawk, that one is
   * worth a bootleg" - had nowhere to happen.
   *
   * So a ship now carries up to `rackSlots` racks, one per TYPE, each with
   * its own count and its own batch quality, and one of them is armed. The
   * one-type-per-rack rule survives intact and for the same reason: a mixed
   * rack makes the cook-off unreadable, and "is this crate the bad one" is
   * the question the batch hash exists to let the player answer.
   *
   * THE OLD FIELDS ARE KEPT AS A VIEW, exactly as ship.gun and ship.shield
   * are kept in step with the slots. `ship.missiles` is the armed rack's
   * count and `ship.missileId` is which rack is armed, so fireMissile, the
   * HUD, the threat check in demandFrom and every save that predates this
   * all keep working without knowing racks exist. The racks are the truth;
   * those two are the old spelling of it.
   */
  var DEFAULT_RACK_SLOTS = 2;

  function rackSlots(ship) {
    var h = hullOf(ship);
    return (h && h.rackSlots) || DEFAULT_RACK_SLOTS;
  }

  /* Migrating read. A save from before racks carries one counter and one
   * type, which is exactly one rack - so it becomes one, in place, the
   * first time anything asks. Nothing has to run at load time. */
  function racksOf(ship) {
    if (!ship) return {};
    if (!ship.racks) {
      ship.racks = {};
      if (ship.missiles > 0) {
        /* AND THE ARMED ID IS PART OF THE MIGRATION. A pre-racks ship could
         * carry rounds with no type recorded — the old code defaulted to
         * Hawk at every read — so the rack is created as Hawk and the ship
         * is ARMED with it here. Without that the trigger points at a rack
         * id of `undefined`, the round never leaves a rail, and the counter
         * silently never moves. */
        var mid = ship.missileId || 'hawk';
        ship.missileId = mid;
        ship.racks[mid] = {
          id: mid,
          n: ship.missiles,
          batch: ship.missileBatch === undefined ? null : ship.missileBatch
        };
      }
    }
    if (!ship.missileId) {
      var first = null;
      for (var k in ship.racks) if (ship.racks[k] && ship.racks[k].n > 0) { first = k; break; }
      if (first) ship.missileId = first;
    }
    return ship.racks;
  }

  function rackList(ship) {
    var racks = racksOf(ship), out = [];
    for (var k in racks) if (racks[k] && racks[k].n > 0) out.push(racks[k]);
    out.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return out;
  }

  /* Push the armed rack into the three legacy fields. Called after every
   * change to a rack, which is the same contract syncLegacy keeps. */
  function syncRacks(ship) {
    var racks = racksOf(ship);
    var armed = racks[ship.missileId];
    /* Rock torpedoes are never what the missile trigger is armed with -
     * they go from the ordnance panel - so a seeker rack, if there is one,
     * takes the trigger instead. */
    if (armed && MISSILES[armed.id] && MISSILES[armed.id].torpedo) {
      var seekers = rackList(ship).filter(function (r) { return !(MISSILES[r.id] && MISSILES[r.id].torpedo); });
      if (seekers.length) armed = null;
    }
    if (!armed || armed.n <= 0) {
      /* The armed rack ran dry. Arm whatever else is aboard rather than
       * leaving the trigger pointed at an empty rail - a player who has
       * bootlegs left should not have to visit a menu to fire them. */
      var list = rackList(ship).sort(function (a, b) {
        var ta = MISSILES[a.id] && MISSILES[a.id].torpedo ? 1 : 0;
        var tb = MISSILES[b.id] && MISSILES[b.id].torpedo ? 1 : 0;
        return ta - tb;                                   // seekers first
      });
      armed = list[0] || null;
      ship.missileId = armed ? armed.id : (ship.missileId || 'hawk');
    }
    ship.missiles = armed ? armed.n : 0;
    ship.missileBatch = armed ? armed.batch : null;
    mountsOf(ship);                 // a rack just started takes its mount now
    return ship;
  }

  /* ---- MOUNTS (2026-12-24, mounts.js) --------------------------------------
   * A rack by NUMBER, so a key can be tied to it: mount 1 is whatever rack
   * sits in mount 1, and one list per ship, one entry per rack she can
   * carry, null where there is none.
   *
   * THE NUMBER STAYS WITH THE RACK. The obvious version - "the second one
   * in rackList" - renumbers every rack the moment one runs dry, because
   * rackList drops empties, and then the thumb that was firing Hawks fires
   * the one Osprey you were saving. So `mount` is written on the rack when
   * it starts and kept; an emptied rack holds its number until another kind
   * needs it, which is also why restocking it comes back on the same key.
   * Racks from before this (old saves, and start.js's kits) have none and
   * are numbered the first time anything asks: seekers first, by id, rock
   * charges after them. Additive in the save; an old build ignores it. */
  function mountsOf(ship) {
    var racks = racksOf(ship), slots = rackSlots(ship), out = [], i;
    for (i = 0; i < slots; i++) out.push(null);
    var torp = function (r) { return MISSILES[r.id] && MISSILES[r.id].torpedo ? 1 : 0; };
    var all = Object.keys(racks).map(function (k) { return racks[k]; }).filter(Boolean);
    var full = all.filter(function (r) { return r.n > 0; }).sort(function (a, b) {
      return torp(a) - torp(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    var dry = all.filter(function (r) { return !(r.n > 0) && r.mount >= 1; });
    var loose = [];
    full.forEach(function (r) {
      if (r.mount >= 1 && r.mount <= slots && !out[r.mount - 1]) out[r.mount - 1] = r;
      else loose.push(r);
    });
    loose.forEach(function (r) {
      var at = -1;
      for (var pass = 0; pass < 2 && at < 0; pass++) {
        for (var j = 0; j < out.length && at < 0; j++) {
          if (out[j]) continue;
          /* First a mount nothing has a claim on, then a dry rack's. */
          if (pass === 0 && dry.some(function (d) { return d.mount === j + 1; })) continue;
          at = j;
        }
      }
      if (at < 0) { at = out.length; out.push(null); }   // over-full (a smaller hull): still reachable
      out[at] = r;
      r.mount = at + 1;
    });
    return out;
  }

  /* FIRE ONE MOUNT, straight from the seat (Astra, 2026-12-24). It arms the
   * rack and pulls the ordinary trigger, so every rule about locks, hung
   * seekers and crimes is fireMissile's and there is one copy of them, and
   * B afterwards repeats the mount you last used. */
  function fireMount(sys, G, t, n, hooks) {
    var s = G.ship;
    function no(why) { if (hooks && hooks.say) hooks.say(why, 3); return false; }
    /* Before the arming: with a round stuck on a rail nothing else leaves,
     * and a refused press must not change what the trigger is on. */
    if (G.hungSeeker) { fireMissile(sys, G, t, hooks); return false; }
    var list = mountsOf(s), r = list[n - 1];
    if (!r) {
      if (!list.length) return no('This hull carries no missile mounts');
      if (n > list.length) return no('No mount ' + n + ' on this hull - she has ' + list.length);
      return no('Missile mount ' + n + ' is empty');
    }
    if (MISSILES[r.id] && MISSILES[r.id].torpedo) return torpedoFromSeat(sys, G, t, r, hooks);
    armRack(s, r.id);
    fireMissile(sys, G, t, hooks);
    return true;
  }

  /* A ROCK TORPEDO FROM THE SEAT IS TWO PRESSES. Astra asked for the panel
   * and its guard, so that a launch means uncovering a switch first, and then,
   * 2026-12-24, for missiles to fire from outside the menus. Both hold if
   * the guard comes to the seat: the first press lifts it, the second
   * launches, and it falls shut by itself. TORP_GUARD_GAP is there because a
   * double-click is one decision, not two, and this one is nuclear. The
   * panel on F5 works as it did. */
  var TORP_GUARD_S = 6, TORP_GUARD_GAP = 0.4;
  function torpedoFromSeat(sys, G, t, r, hooks) {
    var s = G.ship, name = MISSILES[r.id].name;
    function tell(w, d) { if (hooks && hooks.say) hooks.say(w, d || 4); return false; }
    if (s.docked || s.landed) return tell('Not from a berth or the ground');
    if (G.warpIndex > 0) return tell('Not under time compression');
    /* `torpGuard` and not only the cover: a guard left up on the panel was
     * lifted for the panel's switch, and must not make this key one press. */
    if (!G.torpCover || !G.torpGuard || G.torpPick !== r.id) {
      G.torpPick = r.id;
      G.torpCover = true;
      G.torpGuard = { at: t, until: t + TORP_GUARD_S };
      if (hooks && hooks.sound) hooks.sound('warn');
      return tell('LAUNCH GUARD UP  -  ' + name + '. Same key again to launch', TORP_GUARD_S);
    }
    if (G.torpGuard && t - G.torpGuard.at < TORP_GUARD_GAP) return false;
    return launchTorpedo(sys, G, t, r.id, hooks).ok;
  }
  /* The guard a mount key lifted, falling shut. One lifted on the panel
   * has no torpGuard and stays up until the panel drops it, as before. */
  function stepTorpGuard(G, t, hooks) {
    var g = G.torpGuard;
    if (!g) return;
    if (!G.torpCover) { G.torpGuard = null; return; }
    if (t < g.until && t >= g.at) return;
    G.torpGuard = null;
    G.torpCover = false;
    if (hooks && hooks.say) hooks.say('Launch guard down', 2);
  }

  /* Arm a rack by type. Returns what is now armed, or null if that rack is
   * not aboard - the caller says so; this does not talk. */
  function armRack(ship, id) {
    var racks = racksOf(ship);
    if (!racks[id] || racks[id].n <= 0) return null;
    ship.missileId = id;
    syncRacks(ship);
    return racks[id];
  }

  /* The next rack with rounds in it, for the key that cycles them. */
  /* ROCK CHARGES ARE STEPPED OVER (2026-12-24). They cannot be on this
   * trigger - syncRacks hands it back to the first seeker - so with one
   * aboard the cycle said "Guild rock torpedo armed" with a Hawk still on
   * the rail, and any seeker sorted after the torpedo was never reached. */
  function nextRack(ship) {
    var list = rackList(ship).filter(function (r) { return !(MISSILES[r.id] && MISSILES[r.id].torpedo); });
    if (list.length < 2) return null;
    var at = 0;
    for (var i = 0; i < list.length; i++) if (list[i].id === ship.missileId) at = i;
    return armRack(ship, list[(at + 1) % list.length].id);
  }

  /* ---- ordnance that cooks off ------------------------------------------
   * A flat "5% chance to lose 40 hull on launch" is a slot machine: the
   * player cannot fly differently in response, so it is a tax with a die
   * roll attached. Three things turn it into a mechanic.
   *
   * 1. IT HANGS BEFORE IT DETONATES. The motor lights and the seeker fails
   *    to separate. You get an alarm and a few seconds, and what you do
   *    with them is the whole feature.
   *
   * 2. THE ODDS ANSWER TO HOW YOU HAVE BEEN FLYING. Unstable propellant is
   *    unstable WHEN HOT, so the hang chance scales with `ship.heat` — the
   *    gauge is already on the dash and already means something. A player
   *    who holds down a beam and then reaches for bootleg seekers has made
   *    a choice, and the game is entitled to answer it.
   *
   * 3. THE BATCH IS HASHED, NOT ROLLED PER SHOT. A crate carries a hidden
   *    quality derived from the port and the purchase sequence, so some
   *    crates are simply clean and some are bad. Firing a few is how you
   *    find out. That converts raw randomness into INFORMATION THE PLAYER
   *    CAN GO AND ACQUIRE, which is a much better thing to have in a game
   *    about flying somewhere to learn something.
   *
   * WHERE THIS DEPARTS FROM THE ORIGINAL DESIGN, and why. That design had
   * the cook-off destroy the hardpoint the rack sat in, so you were
   * gambling a fitting against the missiles. There is no missile hardpoint
   * in this game — `ship.missiles` is a bare counter on a separate trigger
   * — so there is nothing in that slot to lose, and "jettison the rack"
   * would have been strictly better than doing nothing every single time.
   * A choice with a dominant option is not a choice.
   *
   * So the hung seeker is still a LIVE ROUND. Dump the rack and you lose
   * what is left, for certain, and take nothing. Ride it out and the hang
   * may clear — you keep the crate and the shot — or it cooks off and takes
   * the rack and a piece of the hull with it. The odds of clearing are the
   * same heat you are already looking at, which makes the gauge a risk
   * meter rather than a warning light, and the stake scales with how many
   * rounds are left: gambling with two is cheap and gambling with twelve
   * is a run-ender. */
  var HANG_COLD = 0.02, HANG_WARM = 0.04, HANG_HOT = 0.08;
  var HANG_WINDOW = 2.2;        // s to decide
  var HANG_CLEAR_COLD = 0.75;   // odds it separates late, cold hull
  var HANG_CLEAR_HOT = 0.20;    // ...and glowing
  var COOKOFF_PER_ROUND = 7;    // hull damage per remaining round
  var COOKOFF_FLOOR = 18;

  /* Base hang chance for the hull's current heat, before batch quality. */
  function hangChanceFor(heat) {
    if (heat < 30) return HANG_COLD;
    if (heat <= 70) return HANG_WARM;
    return HANG_HOT;
  }

  /* A crate's hidden quality, 0 (clean) to 1 (rubbish), fixed at purchase.
   * Doubles the base odds at its worst and very nearly cancels them at its
   * best, so two crates of the same ordnance are genuinely different
   * things to be carrying. */
  function batchFactor(ship) {
    var q = ship.missileBatch;
    if (q === undefined || q === null) return 1;
    return 0.25 + q * 1.75;
  }

  /* Heat sink charges — a consumable, not a fitting, so they live on a
   * counter the way seekers do rather than in a slot. */
  var SINK = {
    price: 320,
    bank: 60,          // stored heat pulled out of the hull on activation
    fraction: 0.65,    // share of GENERATED heat taken while live
    capacity: 220,     // units, total, before it ejects itself
    duration: 6,       // seconds
    cooldown: 8,       // seconds before another can be armed
    pitch: 'Ablative mass, one use. Comes back out glowing and stays that way.'
  };

  /* Hulls for sale. Every one satisfies the liftoff rule that sized the
   * surface ports: thrust over fully-laden mass, with the 1.15 margin,
   * clears the strongest gravity any port was built on — so no purchase can
   * strand you on a pad you could land on. The Talon is the ship the game
   * starts you in, priced so the trade-in maths has a base. */
  /* EVERY TANK IS A THIRD BIGGER THAN IT WAS, and the reason is a
   * measurement rather than a feeling.
   *
   * A hull's reach is its tank over its LADEN mass, and the number that
   * matters is not how far you can go but whether you can go at all: a
   * star whose nearest neighbour is further than your range is a star you
   * cannot reach by any route. Measured on the old galaxy, a laden Mule
   * could not reach TEN of them and a laden Peregrine could not reach one.
   * That was never the galaxy's fault; it was the tank's, and it had been
   * true the whole time.
   *
   * 28/20/34/36 -> 37/27/45/48, which puts laden range at 14.9 / 19.0 /
   * 13.1 / 9.9 ly against a worst forced hop of 9.00 in the new cluster
   * (see DEFAULT_STARS). Everything is reachable, with the thinnest margin
   * on the heaviest ship, which is where a margin belongs.
   *
   * AND THE LIFTOFF RULE STILL HOLDS, which is the thing this could have
   * broken quietly. Nine tonnes more tank is nine tonnes more laden mass,
   * so every hull's thrust-to-weight falls: 12.33 -> 11.61 on the Talon,
   * 12.67 -> 12.17 on the Mule. All four still clear MAX_SURFACE_G with
   * its 1.15 margin, so no purchase strands you on a pad you could land
   * on. That ceiling is itself derived from the Talon's laden mass, so it
   * came down 5.8% with everything else — see generate.js. */
  /* THE BIG HULLS GOT DEARER (2026-11-04), as the second half of the
   * economy retune (economy.js, VALUE_REF). Astra: "raise the bigger
   * ships' prices somewhat." Measured, not felt, with
   * tools/measure-economy.cjs ships: a "good run" is the best mixed hold a
   * hull can carry from its home system, in-system or to one of the three
   * nearest claimed stars, every good walked down its shelf and the jump's
   * hydrogen paid; a step is the next hull's yard price less 70% of the
   * one you arrive in, counted in good runs of the one you arrive in.
   *
   *                       old economy,     new economy,     new economy,
   *                       old prices       old prices       these prices
   *   Talon -> Tallyman      0.5              1.4              2.2
   *   Tallyman -> Mule       0.2              0.6              1.1
   *   Mule -> Longhaul       0.5              1.7              2.3
   *   Longhaul -> Leviathan  1.5              5.9              7.3
   *
   * and from the hard start (3,200 cr, the best run the money covers,
   * twice a day, lanes wearing as they are flown) to a Tallyman: 3 runs
   * before, 8 after; 6 from the 7,000 cr purse and gentler near-supply
   * that followed the same day (generate.js SHIP_SPEC.credits). That is the target: a step is a few good runs, a few
   * more than that once lanes wear, and the top of the ladder is a real
   * ambition rather than an afternoon.
   *
   * WHY NOT DEARER. A bigger hold earns less than its size suggests: the
   * good run is 45k on a Talon, 64k on a Tallyman, 77k on a Mule, 86k on a
   * Longhaul and 92k on a Leviathan, because a lane walks its shelf flat
   * long before 300 t. Price the big hulls by their tonnage and they would
   * never pay for themselves; priced like this, each is still worth more
   * than the one under it to somebody who means to use the room.
   *
   * The small hulls — Talon, Dart, Bollard, Sump, Lance, Wren — are where
   * they were: they are what a career starts in (start.js prices its
   * presets off them) and the economy retune already made their first
   * steps slower. Combat and specialist hulls (Cutter, the Syndicate's,
   * the tugs and tenders) are not trade ladders and were not moved. */
  var HULLS = {
    talon: { id: 'talon', size: 'S', name: 'Talon Courier', price: 40000, mesh: 'courier',
             dryMass: 42, thrustKN: 2700, thrusterCap: 16, fuelCap: 37,
             cargoCap: 64, hullMax: 100,
             slots: { hardpoint: 2, utility: 3, internal: 3 },
             /* Two racks: a courier can carry a crate of each and choose. */
             rackSlots: 2,
             powerMW: 9.0, fitMass: 14,
             blurb: 'the ship you started with, and honestly not bad',
             /* ---- what the yard says about it -------------------------
              * Astra: "a paragraph about the ship, who makes it and what
              * it's ideal for."
              *
              * Written per hull rather than generated, and written to say
              * something the stat line does not. A row already tells you
              * the hold, the hull and the reactor; this is for the things
              * a spec sheet cannot hold — who built it, why it is shaped
              * like that, and what kind of career it suits. */
             maker: 'Ardwick Yards, Coldwater',
             about: 'Ardwick has built the Talon for thirty years and has ' +
               'changed almost nothing, which tells you most of what you ' +
               'need to know. It is cheap, it is honest, and there is ' +
               'nothing on it a dockside mechanic has not seen. The hold ' +
               'is larger than the hull suggests because Ardwick gave up ' +
               'on armour early and never looked back. Ideal for a first ' +
               'career: light freight, courier work, and learning which ' +
               'of your mistakes are expensive.' },
    dart:  { id: 'dart', size: 'M', name: 'Dart Interceptor', price: 76000, mesh: 'police',
             dryMass: 30, thrustKN: 3300, thrusterCap: 13, fuelCap: 27,
             cargoCap: 22, hullMax: 80,
             /* THE RULE, checked by the hull-budget test: a reactor must
              * run every core system the hull has room for AND still
              * light the cheapest gun. Only shuttles fly unarmed.
              *
              * Audited rather than assumed, and the audit was a surprise:
              * the Dart looked like the hull that would fail, because
              * shield + heat shield + turret is 5.4 MW of its 7.0 and the
              * cheapest gun needs 1.8. It never fails, because it cannot
              * carry all three anyway — those three weigh 10 t against a
              * 9 t budget, so MASS BINDS BEFORE POWER on this hull and
              * the lockout is unreachable. 7.0 stands. The test is the
              * point: the rule is now enforced rather than believed. */
             slots: { hardpoint: 2, utility: 2, internal: 2 },
             /* ONE. An interceptor is a gun platform with a seat; the space
              * that would be a second crate is why it turns like that. */
             rackSlots: 1,
             powerMW: 7.0, fitMass: 9,
             blurb: 'outruns everything; carries nothing',
             maker: 'Kepner Dynamics',
             about: 'A police interceptor with the badge taken off. Kepner ' +
               'sells the civilian pattern at a loss and makes it back on ' +
               'the fleet contracts, which is why nothing else this fast ' +
               'is this cheap. The hold is an afterthought and the frame ' +
               'does not forgive a hard landing. Ideal for people who ' +
               'need to be somewhere before somebody else is: couriers ' +
               'on a deadline, and anybody whose plan depends on leaving.' },
    peregrine: { id: 'peregrine', size: 'L', name: 'Peregrine Multirole', price: 188000, /* 120,000 before 2026-11-04 */ mesh: 'merc',
             dryMass: 60, thrustKN: 4050, thrusterCap: 19, fuelCap: 45,
             cargoCap: 96, hullMax: 130,
             slots: { hardpoint: 3, utility: 4, internal: 4 },
             /* Two, same as the courier — the extra tonnage went to guns. */
             rackSlots: 2,
             powerMW: 14.0, fitMass: 22,
             blurb: 'the compromise, made well',
             maker: 'Sable & Roan',
             about: 'The hull mercenary outfits buy when they cannot ' +
               'predict the work. Sable & Roan build to survive a bad ' +
               'afternoon rather than to win a race, and it shows in the ' +
               'reactor margin and the hardpoint count. It is not the ' +
               'fastest, the roomiest or the cheapest thing on this list ' +
               'and it is the only one that is never badly wrong. Ideal ' +
               'for a pilot who takes whatever is on the board.' },
    mule:  { id: 'mule', size: 'M', name: 'Mule Freighter', price: 169000, /* 78,000 before 2026-11-04 */ mesh: 'freighter',
             dryMass: 80, thrustKN: 5550, thrusterCap: 21, fuelCap: 48,
             cargoCap: 160, hullMax: 160,
             slots: { hardpoint: 2, utility: 4, internal: 5 },
             /* Three, because a hauler's answer to everything is volume. */
             rackSlots: 3,
             powerMW: 18.0, fitMass: 30,
             blurb: 'slow, vast, and worth robbing',
             maker: 'Drayton Heavy',
             about: 'Drayton do not pretend the Mule is a ship so much as ' +
               'a warehouse with a drive bolted to it, and they are right. ' +
               'It is slow to start, slow to stop and enormous inside, and ' +
               'the ten fitting slots mean it can be made into almost ' +
               'anything given money and patience. Ideal for bulk trade, ' +
               'passenger work with the berths in, and being the reason ' +
               'pirates get out of bed.' },

    /* ---- EVERY SHIP IN THE SKY, 2026-10-19 ------------------------------
     * Astra: "I also want the player to be able to purchase ANY ship type,
     * but only at shipyards can you get a customized L size ship." Asked
     * which ships: "Civilian, plus warships only for a navy you're in good
     * standing with." Asked about the giants: an XL class — "sold only at
     * shipyards, and too big to dock at ordinary ports."
     *
     * Each one flies the model its traffic class already flies (`mesh` is
     * the CLASS key render.js's HULL_ASSIGN maps to a library hull), so a
     * freighter you buy looks like the freighters you have been passing.
     *
     * THE SAME TWO RULES AS THE FOUR ABOVE, checked by the suites: laden
     * range clears the loneliest star in the cluster (tank ≈ a fifth of
     * everything else aboard), and every hull that can land can leave the
     * heaviest world with a port (thrust over laden mass ≥ 11.4). The XL
     * hulls are exempt from the second and only the second: they never
     * land — dockRefusal keeps them off every surface pad and every port
     * not built to take them — so a surface rule they could never be
     * tested against would be a number nobody reads.
     *
     * `military` is the navy's own: sold only at a shipyard of the faction
     * that flies it, only to a captain at that standing with them, and
     * never to one they want. `orderOnly` never sits on a floor — it is
     * built to order at a shipyard or it is not sold at all. */
    wren:  { id: 'wren', size: 'S', name: 'Wren Shuttle', price: 23000, mesh: 'shuttle',
             dryMass: 24, thrustKN: 960, thrusterCap: 10, fuelCap: 14,
             cargoCap: 30, hullMax: 60,
             /* NO HARDPOINT. "Everything flies armed EXCEPT SHUTTLES" is
              * this file's own rule for traffic, and the one you can buy is
              * the same airframe. Trading a gunned ship in for one means
              * selling the gun first, and the yard says so. */
             slots: { hardpoint: 0, utility: 2, internal: 2 },
             rackSlots: 0,
             powerMW: 4.0, fitMass: 6,
             blurb: 'the cheapest way off a planet',
             maker: 'Pell & Daughters',
             about: 'The ship every port has three of and nobody looks at. ' +
               'Pell builds the Wren for crew changes and short hops, and ' +
               'it does those well: it is light, forgiving and almost free ' +
               'to run. It carries no gun because it was never meant to be ' +
               'anywhere a gun would help. Ideal for a pilot rebuilding ' +
               'after a bad loss, or one who would rather not be noticed.' },
    bollard: { id: 'bollard', size: 'S', name: 'Bollard Tug', price: 55000, mesh: 'tug',
             dryMass: 50, thrustKN: 1300, thrusterCap: 22, fuelCap: 20,
             cargoCap: 20, hullMax: 140,
             slots: { hardpoint: 1, utility: 4, internal: 2 },
             rackSlots: 1,
             powerMW: 10.0, fitMass: 16,
             /* The tug models carry grab arms (grabberArm0L/R); the cockpit
              * draws them past the glass (render.js drawGrabArms). */
             grabArms: true,
             blurb: 'all engine and fenders',
             maker: 'Harbour Works Cooperative',
             about: 'A port tug sold off the harbour list, still wearing ' +
               'the scuffs of a thousand berthings. The plating is twice ' +
               'what a ship this size needs, because a tug spends its life ' +
               'being leaned on, and the thruster tanks are enormous for ' +
               'the same reason. The hold is a locker. Her grab arms set ' +
               'station modules in their frames, and that is the work she ' +
               'is sold for: nobody will fit her to mine.' },
    samaritan: { id: 'samaritan', size: 'M', name: 'Samaritan Tender', price: 110000, mesh: 'tender',
             dryMass: 55, thrustKN: 1750, thrusterCap: 18, fuelCap: 26,
             cargoCap: 50, hullMax: 150,
             slots: { hardpoint: 1, utility: 3, internal: 5 },
             rackSlots: 1,
             powerMW: 15.0, fitMass: 24,
             blurb: 'built to survive somebody else\'s fight',
             maker: 'Mercy Orbital',
             about: 'The rescue tender, decommissioned and sold with the ' +
               'red cross painted out. Five internal bays where a fighter ' +
               'would have two, because a tender carries what keeps people ' +
               'alive — habitat, medical, scanners — and a frame that takes ' +
               'a beating while it does. One gun, as an apology. Ideal for ' +
               'a captain who answers maydays, and means to keep doing it.' },
    sump:  { id: 'sump', size: 'M', name: 'Sump Waste Hauler', price: 88000, mesh: 'hauler',
             dryMass: 70, thrustKN: 3800, thrusterCap: 20, fuelCap: 56,
             cargoCap: 180, hullMax: 150,
             slots: { hardpoint: 1, utility: 4, internal: 4 },
             rackSlots: 1,
             powerMW: 14.0, fitMass: 26,
             blurb: 'cheap hold, because of what usually goes in it',
             maker: 'Drayton Heavy',
             about: 'Drayton\'s other freighter, the one they do not put in ' +
               'the brochure. A bigger hold than the Mule for less money, ' +
               'because the Sump was built to carry tailings and the ' +
               'price reflects how few people want one. Scrub her out and ' +
               'she carries anything. Ideal for bulk trade on a budget, ' +
               'and for the waste contracts nobody else will touch.' },
    longhaul: { id: 'longhaul', size: 'L', name: 'Longhaul Freighter', price: 315000, /* 165,000 before 2026-11-04 */ mesh: 'freighter',
             dryMass: 140, thrustKN: 6800, thrusterCap: 30, fuelCap: 100,
             cargoCap: 320, hullMax: 260,
             slots: { hardpoint: 2, utility: 6, internal: 6 },
             rackSlots: 2,
             powerMW: 26.0, fitMass: 44,
             blurb: 'the freighter on every lane',
             maker: 'Drayton Heavy',
             about: 'This is the ship you have been passing on every lane ' +
               'since your first jump — the merchant workhorse, twice the ' +
               'Mule in every direction. Built in orbit and never meant to ' +
               'see a pad, though she can. Twelve slots and a reactor with ' +
               'room in it make her whatever her owner needs. Ideal for a ' +
               'trader who has outgrown medium hulls and wants a fleet.' },
    tanker: { id: 'tanker', size: 'L', name: 'Coldwater Tanker', price: 275000, /* 150,000 before 2026-11-04 */ mesh: 'tanker',
             dryMass: 150, thrustKN: 6800, thrusterCap: 30, fuelCap: 130,
             cargoCap: 280, hullMax: 240,
             slots: { hardpoint: 2, utility: 5, internal: 6 },
             rackSlots: 2,
             powerMW: 24.0, fitMass: 40,
             blurb: 'goes further than anything else on the list',
             maker: 'Coldwater Hydrogen',
             about: 'A hydrogen hauler with her own tanks enlarged until ' +
               'she could cross the gaps her cargo is bound for without ' +
               'drinking it. Nothing civilian has her reach. The hold is a ' +
               'little smaller than the Longhaul\'s and the hull a little ' +
               'softer, because tanks take the room. Ideal for the lonely ' +
               'end of the cluster, and for running fuel where it is short.' },
    cutter: { id: 'cutter', size: 'L', name: 'Naval Cutter', price: 475000, mesh: 'navy',
             dryMass: 110, thrustKN: 2800, thrusterCap: 30, fuelCap: 40,
             cargoCap: 40, hullMax: 320,
             slots: { hardpoint: 4, utility: 5, internal: 5 },
             rackSlots: 3,
             powerMW: 34.0, fitMass: 50,
             /* ALLIED, the same line the military slipspace drive draws:
              * navy standard issue goes to people the navy trusts. */
             military: { minStanding: 40 },
             blurb: 'the navy\'s own, sold to the navy\'s friends',
             maker: 'Fleet yards (any faction\'s)',
             about: 'What the navy dispatches when it means it. Four ' +
               'hardpoints, armour no merchant would pay for, and a ' +
               'reactor built to run all of it at once. A yard will build ' +
               'you one only on the navy\'s word, and the navy gives its ' +
               'word to captains it already counts as allies. Ideal for ' +
               'the hunter, the escort, and anyone who wants to be left ' +
               'alone and has earned the means.' },
    meridian: { id: 'meridian', size: 'XL', name: 'Meridian Liner', price: 625000, /* 420,000 before 2026-11-04 */ mesh: 'liner',
             dryMass: 260, thrustKN: 4600, thrusterCap: 40, fuelCap: 90,
             cargoCap: 120, hullMax: 300,
             slots: { hardpoint: 2, utility: 6, internal: 8 },
             rackSlots: 2,
             powerMW: 32.0, fitMass: 56,
             orderOnly: true,
             blurb: 'a passenger city with a drive',
             maker: 'Meridian Passage',
             about: 'The brightest thing in any sky she is in — hundreds of ' +
               'self-lit windows and the eight internal bays to put people ' +
               'behind them. She docks only where a port was built for her ' +
               'size: a shipyard, a highport, a fleet carrier. Built to ' +
               'order and never sold off a floor. Ideal for passenger work ' +
               'on the settled runs, at a scale nothing smaller can touch.' },
    leviathan: { id: 'leviathan', size: 'XL', name: 'Leviathan Bulk Carrier', price: 975000, /* 600,000 before 2026-11-04 */ mesh: 'bulk',
             dryMass: 420, thrustKN: 9000, thrusterCap: 50, fuelCap: 280,
             cargoCap: 900, hullMax: 420,
             slots: { hardpoint: 2, utility: 6, internal: 8 },
             rackSlots: 2,
             powerMW: 40.0, fitMass: 64,
             orderOnly: true,
             blurb: 'the biggest thing at the dock',
             maker: 'Drayton Heavy',
             about: 'The silhouette that makes a port read as a port. She ' +
               'lies off the station for days at a time and moves more ' +
               'tonnage in one crossing than a Mule does in a season. Slow ' +
               'beyond anything else you can buy; she docks only at ' +
               'shipyards, highports and fleet carriers. Built to order. ' +
               'Ideal for supplying your own holdings, or a market, alone.' },
    capital: { id: 'capital', size: 'XL', name: 'Capital Ship', price: 5625000, mesh: 'capital',
             dryMass: 900, thrustKN: 14000, thrusterCap: 80, fuelCap: 250,
             cargoCap: 200, hullMax: 1500,
             slots: { hardpoint: 8, utility: 8, internal: 10, capital: 2 },
             rackSlots: 6,
             powerMW: 120.0, fitMass: 200,
             orderOnly: true,
             /* Further up the same ladder: a capital is not a reward for
              * being liked, it is a reward for being one of theirs. */
             military: { minStanding: 70 },
             blurb: 'the thing everybody else runs from',
             maker: 'Fleet yards (any faction\'s)',
             about: 'A warship of the line. Two capital mounts, eight ' +
               'hardpoints, and more armour than a small station. No navy ' +
               'sells one; a navy might commission one for a captain it ' +
               'trusts as it trusts its own admirals. She docks only where ' +
               'a port was built for her — shipyards, highports, fleet ' +
               'carriers — and needs a crew to do anything at all. Ideal ' +
               'for a captain who has stopped running.' },
    /* THE CRAWLER (2026-10-20). Astra: "the new station-constructor" —
     * and then, "crawlers be the frame for L size bays, so they become the
     * first bay in a station, and carry the station's components". Her 24
     * container cubes take station component crates (6 S, 4 M, 2 L or 1 XL
     * to a cube — construction.js) or freight; the hold below is all 24
     * cubes as freight, and construction.js shrinks it by the cubes crates
     * take. About 478 m long (Astra's 2026-10-20 re-export) — the biggest hull in the game — so XL and
     * commission-only. Price and stats are Claude's first numbers. */
    crawler: { id: 'crawler', size: 'XL', name: 'Crawler', price: 700000, /* 450,000 before 2026-11-04 */ mesh: 'crawler',
             dryMass: 640, thrustKN: 9500, thrusterCap: 60, fuelCap: 300,
             cargoCap: 600, hullMax: 520,
             slots: { hardpoint: 1, utility: 6, internal: 6 },
             rackSlots: 1,
             powerMW: 40.0, fitMass: 60,
             orderOnly: true,
             constructor: true,
             blurb: 'carries a station to where it will stand',
             maker: 'Drayton Heavy',
             about: 'A station constructor, and the first bay of the ' +
               'station she builds. Her 24 container cubes carry station ' +
               'component crates — six S, four M, two L or one XL to a cube ' +
               '— craned aboard at a shipyard, or ordinary freight in any ' +
               'cube the crates leave. She docks only at shipyards, ' +
               'highports and fleet carriers, and she needs a crew. Built ' +
               'to order. Ideal for a captain who wants a place of their own.' },

    /* ---- EVERY SHIP IN THE SKY, PART TWO (2026-10-20) --------------------
     * Astra: "I want any other non-buyable non-flyable ship type updated
     * with a cockpit, a model name and a cost to build, to buy and what the
     * default outfitting is." Asked which: the trader, the pirate runner,
     * the Syndicate's enforcer and heavy, the unassigned fighter family,
     * the heavy tug and heavy shuttle the Crawler's bay carries, and the
     * fleet carrier too, since it is a station designed to be able to move,
     * though slowly, because the inertia of carrying a whole fleet's worth
     * of cargo takes a while to change its direction of motion.
     *
     * Where the grey ones are sold, Astra: Syndicate-gated. The runner is on
     * the floor where somebody can be bought (`grey`, the same corruption
     * gate as the grey guns); the enforcers only where the Syndicate holds
     * the port, to a captain the Syndicate trusts (`syndicate`, standing
     * with `outlaw`, the same gate as the Syndicate-issue gun).
     *
     * Stats are Claude's first numbers, held to the same two rules as every
     * hull above (laden range, and thrust to leave the heaviest pad). */
    heavytug: { id: 'heavytug', size: 'M', name: 'Hawser Heavy Tug', price: 83000, mesh: 'tug_heavy',
             dryMass: 75, thrustKN: 2300, thrusterCap: 26, fuelCap: 30,
             cargoCap: 30, hullMax: 220,
             slots: { hardpoint: 1, utility: 4, internal: 3 },
             rackSlots: 1,
             powerMW: 14.0, fitMass: 22,
             grabArms: true,
             blurb: 'two arms and the shoulders to use them',
             maker: 'Harbour Works Cooperative',
             about: 'The Bollard\'s big sister, built for the jobs a port ' +
               'tug cannot shift: hull sections, stalled freighters, the ' +
               'crates a Crawler carries out to a building site. Her grab ' +
               'arms reach past the nose, so from the seat you watch them ' +
               'close on whatever you are towing. The plating is the ' +
               'thickest of any civilian M hull. Ideal for station ' +
               'building, and nothing else does it better.' },
    heavyshuttle: { id: 'heavyshuttle', size: 'M', name: 'Heron Heavy Shuttle', price: 75000, mesh: 'shuttle_heavy',
             dryMass: 40, thrustKN: 1900, thrusterCap: 12, fuelCap: 26,
             cargoCap: 80, hullMax: 90,
             /* Unarmed, like every shuttle: the one class that flies without
              * a gun, and the Heron is still a shuttle, only wider. */
             slots: { hardpoint: 0, utility: 2, internal: 3 },
             rackSlots: 0,
             powerMW: 6.0, fitMass: 10,
             blurb: 'a shuttle with a freighter\'s hold',
             maker: 'Pell & Daughters',
             about: 'Pell stretched the Wren sideways until it could carry a ' +
               'cargo pallet and a full crew change at once. She is a ' +
               'shuttle in everything but size: no gun, forgiving on a pad, ' +
               'cheap to run. Builders ferry station crates down to surface ' +
               'sites in her. Ideal for ground work, crew rotations and ' +
               'short heavy hops.' },
    trader: { id: 'trader', size: 'M', name: 'Tallyman Trader', price: 138000, /* 72,000 before 2026-11-04 */ mesh: 'trade',
             dryMass: 60, thrustKN: 4200, thrusterCap: 18, fuelCap: 40,
             cargoCap: 110, hullMax: 120,
             slots: { hardpoint: 2, utility: 3, internal: 4 },
             rackSlots: 2,
             powerMW: 14.0, fitMass: 22,
             blurb: 'the merchant on every short run',
             maker: 'Ardwick Yards, Coldwater',
             about: 'The hull the independent merchants fly between ' +
               'neighbouring worlds. Smaller than the Mule and quicker to ' +
               'turn, with a hold sized for the cargo one captain can sell ' +
               'in one port. Ardwick builds her the way they build the ' +
               'Talon: nothing clever, nothing a dockside mechanic has not ' +
               'seen. Ideal for a trader outgrowing courier work.' },
    runner: { id: 'runner', size: 'M', name: 'Corsair Runner', price: 85000, mesh: 'pirate',
             dryMass: 34, thrustKN: 3600, thrusterCap: 15, fuelCap: 30,
             cargoCap: 40, hullMax: 85,
             slots: { hardpoint: 3, utility: 2, internal: 2 },
             rackSlots: 1,
             powerMW: 10.0, fitMass: 12,
             /* On a floor only where somebody can be bought — the grey
              * guns' own gate. */
             grey: { minCorrupt: 60 },
             blurb: 'fast enough to choose her fights',
             maker: 'nobody who signs their work',
             about: 'What pirates fly. Nobody builds a runner on purpose; ' +
               'they are fast light hulls stripped of everything that is ' +
               'not engine or gun, sold out of the back of yards in ports ' +
               'where the law can be bought. The armour is thin. Ideal for ' +
               'a captain who wants to arrive first, and leave first.' },
    enforcer: { id: 'enforcer', size: 'M', name: 'Syndicate Enforcer', price: 138000, mesh: 'enforcer',
             dryMass: 45, thrustKN: 3900, thrusterCap: 16, fuelCap: 32,
             cargoCap: 30, hullMax: 140,
             slots: { hardpoint: 3, utility: 3, internal: 3 },
             rackSlots: 2,
             powerMW: 14.0, fitMass: 16,
             syndicate: { minStanding: 40 },
             blurb: 'the mob\'s patrol ship',
             maker: 'Syndicate yards',
             about: 'The ship the Syndicate\'s enforcement wing flies ' +
               'when it collects. Quick, well armoured for her size and ' +
               'built to carry three guns. The Syndicate sells her only in ' +
               'ports it holds, and only to captains it already counts as ' +
               'friends. Ideal for anyone who works for the Syndicate, or ' +
               'wants to be mistaken for someone who does.' },
    enforcerheavy: { id: 'enforcerheavy', size: 'M', name: 'Syndicate Heavy', price: 220000, mesh: 'enforcer_heavy',
             dryMass: 70, thrustKN: 4600, thrusterCap: 20, fuelCap: 40,
             cargoCap: 30, hullMax: 240,
             slots: { hardpoint: 4, utility: 3, internal: 4 },
             rackSlots: 2,
             powerMW: 18.0, fitMass: 26,
             syndicate: { minStanding: 70 },
             blurb: 'bolted-on armour and four guns',
             maker: 'Syndicate yards',
             about: 'The enforcer with armour bolted over every flank, sent ' +
               'when a debt has gone unpaid too long. Four hardpoints and ' +
               'a hull that shrugs off a patrol\'s first volley. The ' +
               'Syndicate keeps her for its own: only a captain it trusts ' +
               'as one of its own can buy one. Ideal for the work the ' +
               'enforcer is too light for.' },
    fighter: { id: 'fighter', size: 'S', name: 'Lance Fighter', price: 60000, mesh: 'lance',
             dryMass: 18, thrustKN: 2200, thrusterCap: 10, fuelCap: 14,
             cargoCap: 4, hullMax: 60,
             slots: { hardpoint: 2, utility: 2, internal: 1 },
             rackSlots: 1,
             powerMW: 6.0, fitMass: 6,
             /* The navy's own, like the cutter: a carrier's strike wing. */
             military: { minStanding: 40 },
             blurb: 'a carrier\'s strike wing, one seat at a time',
             maker: 'Fleet yards (any faction\'s)',
             about: 'The fighter a fleet carrier launches by the dozen. Two ' +
               'guns, an engine and a seat. There is almost no hold and no ' +
               'room for anything else. A navy builds one for a captain it ' +
               'already counts as an ally. Ideal for escort work and for ' +
               'pilots who fly for the joy of it.' },
    carrier: { id: 'carrier', size: 'XL', name: 'Fleet Carrier', price: 22500000, mesh: 'carrier',
             dryMass: 3000, thrustKN: 12000, thrusterCap: 120, fuelCap: 1100,
             cargoCap: 2000, hullMax: 4000,
             slots: { hardpoint: 10, utility: 10, internal: 14, capital: 2 },
             rackSlots: 6,
             powerMW: 200.0, fitMass: 400,
             orderOnly: true,
             military: { minStanding: 85 },
             /* Astra: a station designed to be able to move, though pretty
              * slowly. The thrust above is a capital's on four
              * times the mass: she turns like a continent. */
             mobileStation: true,
             blurb: 'a city that can leave',
             maker: 'Fleet yards (any faction\'s)',
             about: 'A fleet carrier: a station built to move, with a ' +
               'whole fleet\'s stores and a city aboard. She changes course ' +
               'slowly, because there is so much of her. Only a navy ' +
               'builds one, and only for a captain it trusts as it trusts ' +
               'its own admirals. She docks only at shipyards and ' +
               'highports. Ideal for a captain who wants to take the ' +
               'station with them.' }
  };

  /* Sizes, smallest first. XL is new with the hulls above and is the only
   * class that can never land: see dockRefusal. */
  var HULL_SIZES = ['S', 'M', 'L', 'XL'];
  function sizeOf(hullId) {
    var h = HULLS[hullId];
    return (h && h.size) || 'M';
  }
  /* L and XL: the hulls whose fittings only a shipyard will change. */
  function bigHull(hullId) {
    var z = sizeOf(hullId);
    return z === 'L' || z === 'XL';
  }

  /* ---- slots, power and mass --------------------------------------------
   * Reactor output and fit tonnage scale off dryMass, so the numbers have a
   * reason rather than a taste. The Mule has the biggest reactor and the
   * fewest guns for its size, which is the right shape for the ship this
   * file already calls "worth robbing".
   *
   * What the budget buys, in one worked example: a Peregrine puts out 14 MW.
   * A Class 3 beam draws 13. Fit one and there is a single megawatt left,
   * which will not run a shield generator. That glass cannon is not a rule
   * anybody wrote down — it falls out of the arithmetic, which is the whole
   * argument for having a budget at all.
   *
   * ONE CATALOGUE, keyed by id, so a slot only ever stores a string. The
   * four older tables above remain the public views onto it: nothing that
   * already reads Combat.GUNS has to learn anything new. */
  /* 'drive' LAST, so every existing key (hardpoint0, internal2 ...) keeps
   * its index and no save's fit map moves. */
  var SLOT_ORDER = ['hardpoint', 'utility', 'internal', 'capital', 'drive', 'core'];
  var SLOT_LABEL = { hardpoint: 'Hardpoint', utility: 'Utility',
                     internal: 'Internal', capital: 'Capital mount',
                     drive: 'Drive', core: 'Slipspace bay' };

  /* ---- THE SLIPSPACE BAY (2026-11-09) --------------------------------------
   * Astra: "you need a slipspace drive or milfuel drive to travel from one
   * star system to another; a class I drive is standard with the spaceframe
   * of the S size ships, and class II comes with M size ships."
   *
   * So the drive core is part of the spaceframe: every hull has ONE bay
   * for it (`core0`), of its own type, and arrives with the civil drive of
   * its size's class in it - I for S, II for M, and (not stated; the same
   * step, chosen 2026-11-09) III for L and IV for XL. Each of those covers
   * its size fully laden, so no hull leaves a yard unable to jump.
   *
   * Its own bay rather than an internal slot, for the cruise drive's
   * reason: every ship in this game has always jumped, so the drive was
   * always aboard, and making it visible must not take a slot or a tonne
   * from anybody. A fighter has one internal slot; a mandatory drive in it
   * would have been a fighter with none. For the same reason the STOCK
   * drive costs nothing against the fit budget - the frame was built round
   * it - and a bigger one costs only what it weighs and draws ABOVE the
   * stock drive (coreAllowance). The bay is never empty: the drive can be
   * replaced (a trade-in, like the cruise drive) but not sold off. */
  var STOCK_CORE = { S: 'I', M: 'II', L: 'III', XL: 'IV' };
  var CORE_CLASSES = ['I', 'II', 'III', 'IV'];
  function stockCoreClass(hullOrId) {
    var h = typeof hullOrId === 'string' ? HULLS[hullOrId] : hullOrId;
    return STOCK_CORE[(h && h.size) || 'S'] || 'I';
  }
  function stockCore(hullOrId) { return 'slipdrive' + stockCoreClass(hullOrId); }
  function coreSlotCount(h) {
    if (!h) return 0;
    return (h.slots && h.slots.core !== undefined) ? h.slots.core : 1;
  }
  function coreAllowance(ship) {
    var cls = stockCoreClass(hullOf(ship)), f = SLIP_FIT.slipdrive;
    return { mass: f.mass[cls] || 0, power: f.power[cls] || 0 };
  }
  /* What an item asks of the fit budget on THIS ship: its own figures,
   * less the stock drive's for whatever sits in the slipspace bay. */
  function budgetMass(ship, item) {
    var m = item.mass || 0;
    return item.slot === 'core' ? Math.max(0, m - coreAllowance(ship).mass) : m;
  }
  function budgetPower(ship, item) {
    var p = item.power || 0;
    return item.slot === 'core' ? Math.max(0, p - coreAllowance(ship).power) : p;
  }

  /* ---- CRUISE DRIVES (2026-10-19) ----------------------------------------
   * Astra: "each drive class ... class two costs about 10 times as much as
   * a class one, class three costs 10 times more again, or you can switch
   * to the milfuel drives. Some ships have a second drive slot, or you can
   * go for multiple class one drives for half the increase that you would
   * get from one class. Milfuel drives travel at five times the speed of
   * normal drives." And, chosen with her: each class doubles the speed;
   * milfuel's five times is on top of the class; and a bigger, heavier
   * ship is slower on the same drive.
   *
   * So the cruise drive's top speed (main.js cruiseLock) is
   *
   *   CRUISE_BASE_C  x  class (1, 2, 4)  x  milfuel (5 while slugs last)
   *                  x  second drive (1 + half the first's ratio)
   *                  x  sqrt(reference mass / this ship's mass now)
   *
   * and the mass lock still has the last word near anything.
   *
   * THE SLOT IS NEVER EMPTY. Every hull leaves the yard with a Class 1
   * (HULL_STANDARD), every save is given one (migrateFit), and the last
   * drive on a ship cannot be sold off it (unfitItem) — a ship with no
   * cruise drive would simply be a ship that cannot cross a system, which
   * is not a choice anybody should be able to make by accident. Buying a
   * drive into a full drive bay trades the old one in at the usual 45%.
   *
   * Big hulls (L and XL) carry two drive slots; everything else one.
   *
   * No mass and no power, deliberately for now: the drive's cost is its
   * price, and putting it in the fit budget would have re-tuned every
   * loadout in the game as a side effect. Easy to add once there is a
   * reason. */
  var CRUISE_BASE_C = 250;          // a laden Talon on a Class 1, in c
  var CRUISE_REF_MASS = 146;        // t: that laden Talon
  var CRUISE_MIL_FACTOR = 5;
  var CRUISE_SECOND_SHARE = 0.5;    // a second drive adds half of what it would alone
  var CRUISE_DRIVES = {};
  (function () {
    var spec = [
      { c: 1, price: 4000,   minDev: 0,    minStanding: -100 },
      { c: 2, price: 40000,  minDev: 0.45, minStanding: 0 },
      { c: 3, price: 400000, minDev: 0.70, minStanding: 10 }
    ];
    for (var i = 0; i < spec.length; i++) {
      var s = spec[i];
      CRUISE_DRIVES['cruise' + s.c] = {
        id: 'cruise' + s.c, name: 'Cruise Drive Class ' + s.c,
        slot: 'drive', kind: 'cruisedrive', cruiseClass: s.c, mil: false,
        price: s.price, mass: 0, power: 0,
        minDev: s.minDev, minStanding: s.minStanding, minCrime: 0, grey: false,
        pitch: s.c === 1 ? 'What every hull leaves the yard with.'
             : 'Twice the speed of the class below it, between the planets.'
      };
      /* The milfuel version: the Chernobyl's gates, because it is the same
       * navy stores and the same slugs. Two and a half times the price of
       * its class. */
      CRUISE_DRIVES['milcruise' + s.c] = {
        id: 'milcruise' + s.c, name: 'Military Cruise Drive Class ' + s.c,
        slot: 'drive', kind: 'cruisedrive', cruiseClass: s.c, mil: true,
        price: Math.round(s.price * 2.5), mass: 0, power: 0,
        minDev: 0.80, minStanding: 40, minCrime: 0, grey: false,
        pitch: 'Five times the speed of its class while it has milfuel to burn, ' +
               'and waste in the hold for every slug. Without slugs it runs as an ordinary drive.'
      };
    }
  })();

  function driveSlotCount(h) {
    if (!h) return 0;
    if (h.slots && h.slots.drive !== undefined) return h.slots.drive;
    return (h.size === 'L' || h.size === 'XL') ? 2 : 1;
  }

  /* The drives bolted on, strongest first. */
  function cruiseDrives(ship) {
    var list = fittedList(ship), out = [];
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'cruisedrive') out.push(list[i]);
    return out;
  }

  /* One drive's own factor: its class, and five times that if it is a
   * milfuel drive with slugs aboard to burn. */
  /* Out of the milfuel TANK (2026-11-09, Slip.milFuelOf), not the hold. */
  function milTank(ship) { return (ship && ship.milFuel) || 0; }
  function driveFactor(item, ship) {
    var f = Math.pow(2, (item.cruiseClass || 1) - 1);
    if (item.mil && milTank(ship) > 1e-6) f *= CRUISE_MIL_FACTOR;
    return f;
  }

  /* Everything above except the mass, which main.js applies against the
   * ship's live mass. An empty bay (a ship that predates drives and has
   * not been migrated) reads as a Class 1, never as zero. */
  function cruiseMultiplier(ship) {
    var ds = cruiseDrives(ship).map(function (d) { return driveFactor(d.item, ship); });
    ds.sort(function (a, b) { return b - a; });
    if (!ds.length) return 1;
    var m = ds[0];
    if (ds.length > 1) m *= 1 + CRUISE_SECOND_SHARE * ds[1] / ds[0];
    return m;
  }

  /* Is a milfuel drive the one doing the work right now? main.js burns
   * slugs instead of reaction mass while it is. */
  function cruiseOnMilfuel(ship) {
    if (milTank(ship) <= 1e-6) return false;
    return cruiseDrives(ship).some(function (d) { return d.item.mil; });
  }

  /* Top cruise speed in c for this ship as loaded, before the mass lock. */
  function cruiseTopC(ship) {
    var mass = (ship && ship.mass) || CRUISE_REF_MASS;
    return CRUISE_BASE_C * cruiseMultiplier(ship) * Math.sqrt(CRUISE_REF_MASS / Math.max(1, mass));
  }

  /* Put a Class 1 in the first drive slot if the ship has no drive at all. */
  function ensureCruiseDrive(ship) {
    if (cruiseDrives(ship).length) return false;
    var key = firstFreeSlot(ship, 'drive');
    if (!key) return false;
    fitMap(ship)[key] = 'cruise1';
    return true;
  }

  /* Every ship has a drive in her slipspace bay (THE SLIPSPACE BAY). A save
   * from before the bay had none - she was jumping on a drive nobody had
   * listed - and is given her size's standard one, which is exactly the
   * drive she was always flying on. A drive core fitted in an internal
   * slot (the first days of the civil drive) moves into the bay. Returns
   * the id fitted, or null if she already had one. */
  function ensureSlipCore(ship) {
    var h = hullOf(ship);
    if (!coreSlotCount(h)) return null;
    var map = fitMap(ship);
    for (var k in map) {
      var it = EQUIPMENT[map[k]];
      if (it && it.slot === 'core' && slotType(k) !== 'core') {
        if (!map.core0) map.core0 = it.id;
        delete map[k];
      }
    }
    if (map.core0 && EQUIPMENT[map.core0]) return null;
    map.core0 = stockCore(h);
    return map.core0;
  }

  /* ---- the two slipspace modules, as things you can actually buy ---------
   * They existed before this: Slip.MODULES has priced a Wake Baffle and a
   * Harmonic Transit Anchor per hull class since the corridor was built, and
   * the corridor reads them. But they lived in a bespoke `ship.modules`
   * field, which meant no shop, no save, no mass, no power and no refusal —
   * a whole parallel outfitting system with one item in each hand.
   *
   * So the DESIGN stays in slipspace.js, where the wake factor and the
   * resist factor are, and the FITTING lives here, where slots and budgets
   * are. Neither file grows a copy of the other's numbers.
   *
   * WHY EIGHT ITEMS AND NOT TWO. Both modules are sized to the hull they
   * cover — an undersized field leaves most of the ship sticking out of it —
   * so the class is not a stat on one item, it is which item you bought.
   * Four classes each, and the budget then tells the story the old bespoke
   * field could not: a Class IV anchor on a Talon is 7 of its 9 megawatts
   * and 11 of its 14 tonnes, which is legal, ruinous, and visibly so before
   * you spend a credit. No rule had to be written to say "don't".
   *
   * MASS AND POWER SCALE WITH COVERAGE, because that is what the class means.
   * The anchor draws heavily and the baffle barely does: holding a corridor
   * open against a harmonic is work, and scattering what you have already
   * left behind is not.
   *
   * The gates match the rest of the catalogue rather than inventing a scale:
   * a baffle sits with the light kit, an anchor with the Class 3 lasers at
   * `warm` standing, because both are what a developed port sells to
   * somebody it likes. */
  var SLIP_FIT = {
    baffle: {
      slotType: 'internal', label: 'Wake Baffle',
      mass: { I: 2, II: 3, III: 4, IV: 6 },
      power: { I: 0.8, II: 1.1, III: 1.5, IV: 2.0 },
      minDev: 0.45, minStanding: 0,
      pitch: 'What you leave at the mouth of a jump, smeared until it is not worth reading.'
    },
    anchor: {
      slotType: 'internal', label: 'Harmonic Transit Anchor',
      mass: { I: 4, II: 6, III: 8, IV: 11 },
      power: { I: 3.2, II: 4.2, III: 5.4, IV: 7.0 },
      minDev: 0.70, minStanding: 10,
      pitch: 'The cheap opportunist stops being able to touch you. The serious one still can.'
    },
    /* The Chernobyl. Heaviest and hungriest thing on the list, because it
     * is a warship's drive and nobody designed it to be polite about a
     * civilian's power budget: a Class IV is 16 t and 9 MW, which on a
     * Talon is most of the ship. That is the honest answer to "why not just
     * fit the biggest one" and it is visible before you spend a credit,
     * the same way the anchor's is.
     *
     * `minDev 0.80` and `minStanding 40` are the tightest gates in the
     * catalogue and they are the point: this is navy standard issue, and a
     * yard sells one to a civilian only if the yard is good enough to build
     * them and the civilian is ALLIED. Nobody stumbles into one. */
    mildrive: {
      slotType: 'core', label: 'Military Slipspace Drive',
      mass: { I: 6, II: 9, III: 12, IV: 16 },
      power: { I: 4.0, II: 5.5, III: 7.2, IV: 9.0 },
      minDev: 0.80, minStanding: 40, group: 'slipcore',
      pitch: 'Half the corridor. It will not take hydrogen, and what it leaves in your hold is nobody\'s idea of clean.'
    },
    /* THE CIVIL DRIVE (2026-11-09, slipspace.js RANGE_BY_CLASS). The
     * drive every hull leaves the yard with, in the slipspace bay - its
     * size's class (THE SLIPSPACE BAY) - and the upgrade a pilot buys to
     * reach further on a tank. Lighter and far less hungry than the
     * military drive of its class, on sale at any decent yard to anyone.
     * The same drive core: `group` 'slipcore', one or the other. */
    slipdrive: {
      slotType: 'core', label: 'Slipspace Drive',
      mass: { I: 5, II: 7, III: 10, IV: 13 },
      power: { I: 2.4, II: 3.3, III: 4.4, IV: 5.8 },
      minDev: 0.60, minStanding: -100, group: 'slipcore',
      pitch: 'Further on a tank than the class below it, on the same hydrogen. The yard keeps your old one as part of the price.'
    }
  };

  var SLIP_MODULES = {};
  (function () {
    if (!Slip || !Slip.MODULES) return;
    var classes = ['I', 'II', 'III', 'IV'];
    for (var kind in SLIP_FIT) {
      var fit = SLIP_FIT[kind], design = Slip.MODULES[kind];
      if (!design) continue;
      for (var c = 0; c < classes.length; c++) {
        var cid = classes[c], price = design.price[cid];
        if (!price) continue;
        var id = kind + cid;
        SLIP_MODULES[id] = {
          id: id,
          name: design.name + ' ' + cid,
          slot: fit.slotType,
          kind: 'slip' + kind,
          /* One of each, whatever the class. Two anchors do not stack — the
           * second field is inside the first — and a Class I under a Class
           * III is the same accounting error the reactors already refuse. */
          uniqueGroup: fit.group || 'slip' + kind,
          slipKind: kind, slipClass: cid,
          price: price,
          mass: fit.mass[cid], power: fit.power[cid],
          minDev: fit.minDev, minStanding: fit.minStanding,
          minCrime: 0, grey: false,
          pitch: fit.pitch,
          blurb: design.blurb
        };
      }
    }
  })();

  var EQUIPMENT = {};
  (function () {
    var tables = [GUNS, TURRETS, MODULES, SLIP_MODULES, CRUISE_DRIVES];
    for (var i = 0; i < tables.length; i++) {
      for (var k in tables[i]) {
        var item = tables[i][k];
        if (!item || !item.id) continue;
        EQUIPMENT[item.id] = item;
        /* AND under the key it was found at, so every legacy id resolves
         * here too. This is not a convenience for tests: a save written
         * before the particle retier stores `c1pulse` in a slot, and a
         * lookup that missed it would silently drop the player's gun on
         * load. Aliases must reach the table the fit system reads. */
        EQUIPMENT[k] = item;
      }
    }
  })();

  /* Missiles are deliberately NOT in the slot system yet. They are still the
   * flat `ship.missiles` counter the rack code expects, and turning them
   * into an internal module is the ordnance phase's job — half a migration
   * is worse than none. */

  function hullOf(ship) { return HULLS[(ship && ship.hullId) || 'talon']; }

  /* Every slot this hull has, in a stable order, as keys like 'hardpoint0'.
   * A key is what a fit is stored against, so it has to be derived the same
   * way every time. */
  function slotKeys(ship) {
    var h = hullOf(ship), out = [];
    if (!h || !h.slots) return out;
    for (var i = 0; i < SLOT_ORDER.length; i++) {
      var type = SLOT_ORDER[i];
      var n = type === 'drive' ? driveSlotCount(h) : type === 'core' ? coreSlotCount(h) : (h.slots[type] || 0);
      /* Hardpoints cut out of her hold come after the hull's own, so no
       * fitted gun, fire group or muzzle moves when one is added. */
      if (type === 'hardpoint') n += convList(ship).length;
      for (var j = 0; j < n; j++) out.push(type + j);
    }
    return out;
  }

  function slotType(key) { return String(key).replace(/\d+$/, ''); }

  function fitMap(ship) {
    if (!ship.fit || typeof ship.fit !== 'object') ship.fit = {};
    return ship.fit;
  }

  /* What is actually bolted on, as {key, type, item}. Skips anything whose
   * slot no longer exists — which is how a downsized hull is discovered. */
  function fittedList(ship) {
    var map = fitMap(ship), keys = slotKeys(ship), out = [];
    for (var i = 0; i < keys.length; i++) {
      var id = map[keys[i]];
      if (id && EQUIPMENT[id]) {
        out.push({ key: keys[i], type: slotType(keys[i]), item: EQUIPMENT[id] });
      }
    }
    return out;
  }

  /* The gunnery bonus for a ship, or none: crew.js may not be loaded (a
   * test of the yard alone) and a ship may have nobody aboard. */
  var NO_GUNNERY = { heatMul: 1, powerMul: 1, dmgMul: 1, coneMul: 1, trackMul: 1, slipMul: 1 };
  function gunneryOf(ship) {
    var Cr = global.Crew;
    return (Cr && Cr.gunnery && ship) ? Cr.gunnery(ship) : NO_GUNNERY;
  }
  function gunPowerMul(ship) { return gunneryOf(ship).powerMul; }

  /* ---- THE SURVEY SWITCH (2026-12-12, Astra's playtest) -------------------
   * Every survey-type instrument - scanner grades, gravimeters, the
   * magnetometer, the weather sounders - used to map passively whenever
   * you were in orbit, and survey.js walks the arc a warped frame sweeps,
   * so a Guild payout could be farmed in seconds at a million times. Her
   * design: the instruments are OFF until you switch them on, one switch
   * for all of them; switching on takes SURVEY_SPIN_S real seconds to spin
   * up; while on, time warp is held to SURVEY_WARP (main.js, the same cap
   * machinery as an encounter's), and they draw reactor power only then.
   *
   * The state is `ship.surveyOn` (saved, additive: a missing flag is off,
   * which is what an older career gets) and `ship.surveySpin`, 0..1 of the
   * way spun up (not saved: a reload spins up again, a few seconds). */
  var SURVEY_KINDS = { survey: 1, gravity: 1, magnet: 1, sounder: 1 };
  var SURVEY_SPIN_S = 4, SURVEY_WARP = 500;
  function isSurveyItem(item) { return !!(item && SURVEY_KINDS[item.kind]); }
  function surveyFitted(ship) {
    if (!ship) return false;
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (isSurveyItem(list[i].item)) return true;
    return false;
  }
  function surveyOn(ship) { return !!(ship && ship.surveyOn === true); }
  /* Switched on AND spun up AND something to run: only then does
   * anything map. */
  function surveyRunning(ship) { return surveyOn(ship) && (ship.surveySpin || 0) >= 1 && surveyFitted(ship); }
  /* 'none' (nothing fitted), 'off', 'spin' (on, spinning up), 'on'. */
  function surveyState(ship) {
    if (!surveyFitted(ship)) return 'none';
    if (!surveyOn(ship)) return 'off';
    return (ship.surveySpin || 0) >= 1 ? 'on' : 'spin';
  }
  /* Throw the switch. Refusals carry their reason (doctrine 5). */
  function setSurvey(ship, on) {
    if (!ship) return { ok: false, why: 'no ship' };
    if (!on) {
      var was = surveyOn(ship);
      ship.surveyOn = false; ship.surveySpin = 0;
      return { ok: true, why: was ? 'Survey instruments off' : 'Survey instruments already off' };
    }
    if (!surveyFitted(ship)) return { ok: false, why: 'no survey instrument fitted - a scanner, gravimeter, magnetometer or sounder' };
    var fs = fitSummary(ship);
    if (fs.powerCap > 0 && fs.powerFreeOn < -1e-9) {
      return { ok: false, why: 'the instruments need ' + fs.powerSurvey.toFixed(1) + ' MW and the reactor has ' +
               Math.max(0, fs.powerFree).toFixed(1) + ' free' };
    }
    if (surveyOn(ship)) return { ok: true, why: 'Survey instruments already on' };
    ship.surveyOn = true; ship.surveySpin = 0;
    return { ok: true, why: 'Survey instruments spinning up' };
  }
  function toggleSurvey(ship) { return setSurvey(ship, !surveyOn(ship)); }
  /* Real seconds, not ship seconds: it is the hardware warming, and at a
   * held 500x it would otherwise be up before the frame was drawn. */
  function spinSurvey(ship, dtReal) {
    if (!surveyOn(ship)) { if (ship) ship.surveySpin = 0; return; }
    if (!surveyFitted(ship)) { ship.surveyOn = false; ship.surveySpin = 0; return; }
    ship.surveySpin = Math.min(1, (ship.surveySpin || 0) + Math.max(0, dtReal || 0) / SURVEY_SPIN_S);
  }

  /* ---- THE SURVEY POWER BOOST (2027-01-01) --------------------------------
   * The owner's decision of 2026-12-31 and 2027-01-01: spare reactor power
   * sent to the survey instruments improves the survey's yield, by a chance
   * proportional to the extra power. What the yield is and how the chance
   * is spent belong to survey.js (THE POWER BOOST, above its markAt); this
   * is the power's side of it.
   *
   * The setting is `ship.surveyBoost`: 0 OFF, 1 HALF, 2 ALL of the SPARE
   * power - what the reactor has left with everything fitted and the survey
   * switch on. Saved, additive: a missing or odd value is OFF, which is
   * what an older career and every NPC and fleet ship gets.
   *
   * ONLY THE INSTRUMENTS THAT KEEP A MAP take it, and only their draw is
   * the figure the chance is judged against. A gravimeter keeps no coverage
   * (gravity.js reads the world directly), so there is nothing of its to
   * speed up - and counting its 6 MW would make a ship boost worse for
   * carrying one. */
  var SURVEY_BOOST = [0, 0.5, 1], BOOST_WORD = ['off', 'HALF', 'ALL'];
  var MAP_KINDS = { survey: 1, magnet: 1, sounder: 1 };
  function isMapItem(item) { return !!(item && MAP_KINDS[item.kind]); }
  function boostLevel(ship) {
    var l = ship ? ship.surveyBoost : 0;
    return l === 1 || l === 2 ? l : 0;
  }
  /* The figures, and the reasons (doctrine 5):
   *   spare  MW left with everything on        would  MW the setting asks for
   *   sent   MW going to the instruments NOW   inst   MW the mapping instruments draw
   *   block  why NO setting but OFF could be chosen on this ship, or ''
   *   why    why nothing is being sent although the setting asks for it, or '' */
  function surveyBoost(ship) {
    var fs = fitSummary(ship), level = boostLevel(ship);
    var would = fs.powerMap > 0 ? SURVEY_BOOST[level] * fs.powerSpare : 0;
    var block = !surveyFitted(ship) ? 'no instrument fitted'
              : !(fs.powerMap > 0) ? 'a gravimeter keeps no map'
              : !(fs.powerSpare > 0) ? 'no spare reactor power' : '';
    var why = !level ? '' : block ? block : !surveyOn(ship) ? 'survey is off, it takes effect when switched on' : '';
    return { level: level, frac: SURVEY_BOOST[level], spare: fs.powerSpare, would: Math.round(would * 100) / 100,
             sent: fs.powerBoost, inst: fs.powerMap, block: block, why: why };
  }
  /* Choose the setting. Refusals carry their reason (doctrine 5). OFF is
   * never refused. It may be chosen with the switch off - it is a setting,
   * like a thermostat - and then it says when it will take effect. */
  function setSurveyBoost(ship, level) {
    if (!ship) return { ok: false, why: 'no ship' };
    if (level !== 0 && level !== 1 && level !== 2) return { ok: false, why: 'the survey boost is OFF, HALF or ALL' };
    if (level === 0) { ship.surveyBoost = 0; return { ok: true, why: 'Survey boost off' }; }
    if (!surveyFitted(ship)) return { ok: false, why: 'no survey instrument fitted to boost - a scanner, magnetometer or sounder' };
    var fs = fitSummary(ship);
    if (!(fs.powerMap > 0)) return { ok: false, why: 'a gravimeter keeps no map to speed up - the boost needs a scanner, magnetometer or sounder' };
    if (!(fs.powerSpare > 0)) {
      return { ok: false, why: 'no spare reactor power to send - the fit takes all ' + fs.powerCap.toFixed(1) + ' MW with the instruments on' };
    }
    ship.surveyBoost = level;
    var mw = (SURVEY_BOOST[level] * fs.powerSpare).toFixed(1);
    return { ok: true, why: 'Survey boost ' + BOOST_WORD[level] + ' - ' + mw + ' MW ' +
             (surveyOn(ship) ? 'to the instruments' : 'once the instruments are switched on') };
  }
  /* The button: OFF, HALF, ALL and round again. A refusal leaves it where
   * it was and says why. */
  function cycleSurveyBoost(ship) { return setSurveyBoost(ship, (boostLevel(ship) + 1) % 3); }

  function fitSummary(ship) {
    var h = hullOf(ship), list = fittedList(ship);
    var power = 0, mass = 0, bonus = 0, surveyP = 0, mapP = 0;
    /* A cool hand at the gunnery console runs the forward guns on less
     * (crew.js gunnery, 2026-10-25) — and Astra chose that it counts here,
     * at the yard, so a good one lets her fit more gun than the reactor
     * would carry bare. Pay them off and the ship is over budget, which
     * fireGroup turns into guns that cycle slower. */
    var gm = gunPowerMul(ship);
    for (var i = 0; i < list.length; i++) {
      var pw = budgetPower(ship, list[i].item) * (list[i].item.kind === 'gun' ? gm : 1);
      /* The survey instruments draw only while switched on (the survey
       * switch, above); their draw is kept apart so the yard can still
       * judge a fit as if it were on. */
      if (isSurveyItem(list[i].item)) surveyP += pw; else power += pw;
      if (isMapItem(list[i].item)) mapP += pw;
      mass += budgetMass(ship, list[i].item);
      bonus += list[i].item.powerBonus || 0;      // reactors
    }
    var on = surveyOn(ship), powerOn = power + surveyP;
    if (on) power = powerOn;
    var cap = ((h && h.powerMW) || 0) + bonus;
    /* THE SURVEY BOOST (2027-01-01, above): a share of what is SPARE with
     * everything on, sent to the mapping instruments while the switch is
     * on. It is drawn NOW, so it goes into `power` and every live reader
     * sees it - the reactor rows, the field sweep's charge time, and the
     * gun brown-out in fireGroup. It is deliberately NOT in powerOn: the
     * yard (canFit) and the switch (setSurvey) judge the FIT, and a ship
     * left on ALL would otherwise have every purchase refused for want of
     * 0.0 MW. Being a share of the spare, it takes powerFree to zero at ALL
     * and never below: an over-budget ship has nothing spare and sends
     * nothing, so the boost cannot cause or deepen a brown-out. */
    var spare = Math.max(0, cap - powerOn), lvl = boostLevel(ship);
    var boostP = on && lvl && mapP > 0 ? SURVEY_BOOST[lvl] * spare : 0;
    power += boostP;
    return {
      /* What she is drawing NOW: the survey instruments only if on. */
      powerUsed: Math.round(power * 100) / 100,
      powerCap: Math.round(cap * 100) / 100,
      powerBonus: bonus,
      powerFree: Math.round((cap - power) * 100) / 100,
      /* And with the survey switch on, whatever it is now: what the yard
       * judges a fit by, since a fit the reactor could never run with the
       * instruments on is a fit that does not work (doctrine 5). */
      powerSurvey: Math.round(surveyP * 100) / 100,
      surveyOn: on,
      powerUsedOn: Math.round(powerOn * 100) / 100,
      powerFreeOn: Math.round((cap - powerOn) * 100) / 100,
      /* The boost's figures: what is spare with everything on, how much of
       * it is going to the instruments now, and what the instruments that
       * keep a map draw between them (no gravimeter). */
      powerSpare: Math.round(spare * 100) / 100,
      powerBoost: Math.round(boostP * 100) / 100,
      powerMap: Math.round(mapP * 100) / 100,
      boost: lvl,
      massUsed: Math.round(mass * 100) / 100,
      massCap: (h && h.fitMass) || 0,
      massFree: Math.round(((h && h.fitMass || 0) - mass) * 100) / 100,
      slots: list.length, slotsTotal: slotKeys(ship).length
    };
  }

  /* Can this go here, and if not, WHY NOT — in words the yard can print.
   * A greyed-out button that will not say what is wrong is indistinguishable
   * from a bug, so every refusal carries its reason. */
  function canFit(ship, id, key) {
    var item = EQUIPMENT[id];
    if (!item) return { ok: false, why: 'no such equipment' };
    /* ONE LASER ON THE ARMS (Astra, 2026-12-19): the two hulls with grab
     * arms were "for building station infrastructure only" (2026-12-16) and
     * so took no mining laser; then "let them fit mining lasers again, but
     * one mining laser, not multiple". So a tug may cut what her arms then
     * carry, but she is never a full miner. Swapping the one she has (same
     * slot) is still a swap, not a second. */
    if (id === 'mininglaser' && hullOf(ship) && hullOf(ship).grabArms) {
      var lasers = fittedList(ship);
      for (var ml = 0; ml < lasers.length; ml++) {
        if (lasers[ml].item.id === 'mininglaser' && lasers[ml].key !== key) {
          return { ok: false, why: 'the ' + hullOf(ship).name + ' carries one mining laser at most - her arms do the rest' };
        }
      }
    }
    /* The slipspace bay is never empty, so a drive for it is always a
     * replacement of whatever is there - never "no free slot", and never
     * "already fitted" for the drive core it is replacing. */
    if ((key === undefined || key === null) && item.slot === 'core') key = 'core0';

    /* Built for a hull of a size (2026-12-24, the FTL radios). */
    if (item.minSize && hullOf(ship) && HULL_SIZES.indexOf(hullOf(ship).size) < HULL_SIZES.indexOf(item.minSize)) {
      return { ok: false, why: item.name + ' needs a hull of size ' + item.minSize + ' or bigger - the ' + hullOf(ship).name + ' is ' + hullOf(ship).size };
    }

    /* One is enough. Lasers stack across hardpoints quite happily; a second
     * shield generator, heat shield or turret is dead weight the legacy
     * mirror will never look at. */
    var group = item.uniqueGroup || (item.unique ? item.id : null);
    if (group) {
      var have = fittedList(ship);
      for (var u = 0; u < have.length; u++) {
        var g = have[u].item.uniqueGroup ||
                (have[u].item.unique ? have[u].item.id : null);
        if (g === group && have[u].key !== key) {
          return { ok: false, why: have[u].item.id === id
                   ? item.name + ' is already fitted'
                   : have[u].item.name + ' is already fitted — sell it first' };
        }
      }
    }

    var keys = slotKeys(ship);
    if (key === undefined || key === null) {
      key = firstFreeSlot(ship, item.slot);
      if (!key) return { ok: false, why: 'no free ' + (SLOT_LABEL[item.slot] || item.slot).toLowerCase() + ' slot' };
    }
    if (keys.indexOf(key) < 0) return { ok: false, why: 'this hull has no ' + key };
    if (slotType(key) !== item.slot) {
      return { ok: false, why: item.name + ' needs a ' +
               (SLOT_LABEL[item.slot] || item.slot).toLowerCase() + ' slot' };
    }

    /* Budgets are checked as if the target slot were already empty, so
     * REPLACING a gun with a bigger one is judged on the swap rather than
     * on the pair — otherwise every upgrade would be refused for the draw
     * of the thing it is replacing. */
    var occupant = fitMap(ship)[key];
    var sum = fitSummary(ship);
    /* Judged with the survey switch ON, whichever way it is thrown: the
     * yard must not sell a fit that browns out the moment you survey. */
    var freeP = sum.powerFreeOn, freeM = sum.massFree;
    if (occupant && EQUIPMENT[occupant]) {
      var occ = EQUIPMENT[occupant];
      freeP += budgetPower(ship, occ) * (occ.kind === 'gun' ? gunPowerMul(ship) : 1) - (occ.powerBonus || 0);   // pulling a reactor costs its bonus
      freeM += budgetMass(ship, occ);
    }
    /* Net demand, because a reactor is an item with negative draw: what it
     * asks of the budget is its own consumption minus what it contributes. */
    /* A gun is judged at the draw the gunnery console runs it on. */
    var drawP = budgetPower(ship, item) * (item.kind === 'gun' ? gunPowerMul(ship) : 1);
    var demandP = drawP - (item.powerBonus || 0);
    if (demandP > freeP + 1e-9) {
      return { ok: false, key: key, why: 'needs ' + drawP.toFixed(1) +
               ' MW' + (item.slot === 'core' ? ' over the standard drive' : '') + ', only ' + freeP.toFixed(1) + ' free' };
    }
    if (budgetMass(ship, item) > freeM + 1e-9) {
      return { ok: false, key: key, why: 'needs ' + budgetMass(ship, item).toFixed(1) +
               ' t' + (item.slot === 'core' ? ' over the standard drive' : '') + ', only ' + freeM.toFixed(1) + ' free' };
    }
    /* A HAB UNIT IS BUILT INTO THE HOLD, so it cannot be fitted around
     * cargo that is already in there. Refused with the number rather than
     * silently overfilling the hull, which is what writing cargoCap below
     * a full hold would do. */
    if ((item.hold || 0) > 0) {
      var hold = global.Sim ? global.Sim.cargoMass(ship) : 0;
      var capAfter = (hullOf(ship) || { cargoCap: 0 }).cargoCap - (item.hold || 0) -
                     habHoldCost(ship, key) - convHoldTotal(ship);
      if (hold > capAfter + 1e-9) {
        return { ok: false, key: key, why: 'the hold is too full — needs ' +
                 Math.ceil(hold - capAfter) + ' t off first' };
      }
    }
    return { ok: true, key: key };
  }

  /* Hold given up to hab units ALREADY fitted, ignoring the slot being
   * filled — the same "judge the swap, not the pair" rule the power and
   * mass budgets above use. */
  function habHoldCost(ship, exceptKey) {
    var have = fittedList(ship), n = 0;
    for (var i = 0; i < have.length; i++) {
      if (have[i].key === exceptKey) continue;
      n += have[i].item.hold || 0;
    }
    return n;
  }

  /* ---- HOLD INTO A HARDPOINT (2026-11-20) ----------------------------------
   * Astra: "adding another gun hardpoint in exchange for cargo space?" and
   * then, asked: a flat cost by hull size, up to two, both a registered
   * conversion and a concealed one, and shuttles may take one too.
   *
   * A conversion is a SLOT, not a gun. It gives her one more hardpoint and
   * takes a fixed bite of the hold for the mount, the magazine and the
   * power trunk; the gun that goes in it is bought and fitted as any other,
   * against the same reactor and mass budget. That budget is the real
   * limit - most hulls run out of megawatts before they run out of hold -
   * which is why two is a ceiling rather than a recommendation.
   *
   * FLAT BY SIZE, not a share of the hold. A share would charge a Leviathan
   * 100 t for one gun; flat, a big freighter barely notices and an
   * interceptor gives up half of very little, which is the right way round:
   * a gun is a gun whatever it is bolted to.
   *
   * REGISTERED at a shipyard: it is on her papers, every scan sees the gun.
   * CONCEALED at any yard where the law can be bought (corruption 60, the
   * grey shelf's own gate): a panel over the barrel and no paperwork. It
   * takes a little less hold - nobody built the certified magazine
   * bulkhead - and costs more, because the crew is paid to forget. Pirates
   * size her up without it. The FIRST SHOT opens the panel for good: from
   * then on it is just a gun, and if the law saw it fire, carrying it is a
   * charge (BOUNTY.armament).
   *
   * Stored on the ship as { hull, list: ['open' | 'hidden', ...] } and read
   * only while `hull` is still her hull: a conversion is cut into a frame,
   * and a different frame has none - no hook on every place a hull can
   * change, which is how a missed one would leave a Mule with a Talon's
   * extra gun. The hold is never written down, only derived (syncLegacy),
   * so taking one out gives the tonnes back exactly. */
  var CONV_HOLD = { S: 6, M: 10, L: 16, XL: 24 };
  var CONV_PRICE = { S: 9000, M: 15000, L: 26000, XL: 45000 };
  var CONV_MAX = 2;
  var CONV_HIDDEN_HOLD = 0.75;      // of the registered bite
  var CONV_HIDDEN_PRICE = 1.6;      // of the registered price
  var CONV_HIDDEN_CORRUPT = 60;     // where a yard crew can be paid to forget
  var CONV_REMOVE = 0.25;           // of the price, to cut one back out

  function convList(ship) {
    var c = ship && ship.conv;
    return (c && c.hull === (ship.hullId || 'talon') && Array.isArray(c.list)) ? c.list : [];
  }
  function convSize(ship) { var h = hullOf(ship); return (h && CONV_HOLD[h.size]) ? h.size : 'S'; }
  function convHold(ship, kind) {
    var base = CONV_HOLD[convSize(ship)];
    return kind === 'hidden' ? Math.round(base * CONV_HIDDEN_HOLD) : base;
  }
  function convHoldTotal(ship) {
    var l = convList(ship), n = 0;
    for (var i = 0; i < l.length; i++) n += convHold(ship, l[i]);
    return n;
  }
  function convPrice(ship, kind) {
    var base = CONV_PRICE[convSize(ship)];
    return kind === 'hidden' ? Math.round(base * CONV_HIDDEN_PRICE) : base;
  }
  /* The slot key of conversion i: after every hardpoint the hull has. */
  function convKey(ship, i) {
    var h = hullOf(ship);
    return 'hardpoint' + (((h && h.slots && h.slots.hardpoint) || 0) + i);
  }
  function convIndexOf(ship, key) {
    var l = convList(ship);
    for (var i = 0; i < l.length; i++) if (convKey(ship, i) === key) return i;
    return -1;
  }
  /* Still behind its panel: a concealed mount that has never fired. */
  function isHiddenKey(ship, key) {
    var i = convIndexOf(ship, key);
    return i >= 0 && convList(ship)[i] === 'hidden' && !(ship.conv && ship.conv.exposed);
  }
  /* Guns a stranger can see on her: everything except what is still
   * behind a panel. What pirates and runners size her up by. */
  function visiblyArmed(ship) {
    if (!ship) return false;
    if (ship.turret || ship.missiles > 0) return true;
    var map = ship.fit || {};
    for (var k in map) {
      if (!map[k] || !/^hardpoint/.test(k)) continue;
      if (!isHiddenKey(ship, k)) return true;
    }
    return false;
  }

  function convRefusal(G, port, kind) {
    var s = G && G.ship;
    if (!s) return 'no ship';
    var yr = yardRefusal(G);
    if (yr) return yr;
    if (kind === 'hidden') {
      var corr = G.sys ? systemCorruption(G, G.sys) : 0;
      if (corr < CONV_HIDDEN_CORRUPT) return 'nobody here will cut a hidden mount - the law cannot be bought';
    } else if (!isShipyard(port)) {
      return 'only a shipyard cuts and registers a new hardpoint';
    }
    if (convList(s).length >= CONV_MAX) return 'two is all her frame will take';
    var h = hullOf(s), cost = convHold(s, kind);
    var capAfter = (h ? h.cargoCap : 0) - habHoldCost(s, null) - convHoldTotal(s) - cost;
    if (capAfter < 0) return 'her hold is too small to give up ' + cost + ' t';
    var held = global.Sim ? global.Sim.cargoMass(s) : 0;
    if (held > capAfter + 1e-9) return 'the hold is too full - needs ' + Math.ceil(held - capAfter) + ' t off first';
    var price = convPrice(s, kind);
    if ((s.credits || 0) < price) return 'costs ' + price + ' cr, you have ' + Math.floor(s.credits || 0);
    return null;
  }

  function convert(G, port, kind) {
    kind = kind === 'hidden' ? 'hidden' : 'open';
    var why = convRefusal(G, port, kind);
    if (why) return { ok: false, why: why };
    var s = G.ship, price = convPrice(s, kind);
    if (!s.conv || s.conv.hull !== (s.hullId || 'talon')) s.conv = { hull: s.hullId || 'talon', list: [], exposed: false };
    s.conv.list.push(kind);
    s.credits -= price;
    syncLegacy(s);
    var key = convKey(s, s.conv.list.length - 1);
    jot(G, 'ship', (kind === 'hidden' ? 'A concealed hardpoint cut into the hold' : 'A new hardpoint cut and registered') +
        ' - ' + convHold(s, kind) + ' t of hold, ' + price + ' cr');
    return { ok: true, key: key, price: price, hold: convHold(s, kind) };
  }

  /* Cutting one back out. The mount has to be empty (sell the gun first,
   * which is a row on the same page), and the hardpoints above it close
   * up so nothing points at a slot that is not there. A concealed mount
   * comes out wherever one could be cut; any shipyard removes either. */
  function unconvertRefusal(G, port, i) {
    var s = G && G.ship, l = convList(s);
    if (!(i >= 0 && i < l.length)) return 'no such conversion';
    var yr = yardRefusal(G);
    if (yr) return yr;
    if (!isShipyard(port) && !(l[i] === 'hidden' && G.sys && systemCorruption(G, G.sys) >= CONV_HIDDEN_CORRUPT)) {
      return 'only a shipyard cuts a hardpoint back out';
    }
    var id = (s.fit || {})[convKey(s, i)];
    if (id) return 'take the ' + ((EQUIPMENT[id] && EQUIPMENT[id].name) || id).toLowerCase() + ' off it first';
    var price = Math.round(convPrice(s, l[i]) * CONV_REMOVE);
    if ((s.credits || 0) < price) return 'costs ' + price + ' cr, you have ' + Math.floor(s.credits || 0);
    return null;
  }
  function unconvert(G, port, i) {
    var why = unconvertRefusal(G, port, i);
    if (why) return { ok: false, why: why };
    var s = G.ship, l = s.conv.list, price = Math.round(convPrice(s, l[i]) * CONV_REMOVE);
    var fit = fitMap(s), groups = groupMap(s);
    for (var j = i; j < l.length - 1; j++) {
      var to = convKey(s, j), from = convKey(s, j + 1);
      if (fit[from]) fit[to] = fit[from]; else delete fit[to];
      if (groups[from]) groups[to] = groups[from]; else delete groups[to];
      if (G.gunCool) delete G.gunCool[to];
    }
    var last = convKey(s, l.length - 1);
    delete fit[last]; delete groups[last];
    var kind = l.splice(i, 1)[0];
    if (!l.some(function (k) { return k === 'hidden'; })) s.conv.exposed = false;
    s.credits -= price;
    syncLegacy(s);
    jot(G, 'ship', 'A ' + (kind === 'hidden' ? 'concealed ' : '') + 'hardpoint cut back out - the hold has its ' +
        convHold(s, kind) + ' t back');
    return { ok: true, price: price, hold: convHold(s, kind) };
  }

  /* THE FIRST SHOT FROM BEHIND A PANEL. The panel is open for good; and if
   * a cutter or a warship could see her fire it, the gun is on her charge
   * sheet with whoever runs this system. Fired from fireGroup. */
  function exposeHidden(sys, G, t, hooks) {
    var s = G.ship;
    if (!s || !s.conv || s.conv.exposed) return false;
    s.conv.exposed = true;
    var Sm = global.Sim;
    var cop = (sys && Sm && Sm.policeNearby) ? Sm.policeNearby(sys, t, s.pos) : null;
    if (hooks && hooks.say) hooks.say('The hidden mount is open - anyone watching has seen the gun', 5);
    /* The Syndicate's own heavies are police-kind and do not care: a
     * hidden gun is their trade, not their crime. */
    if (cop && cop.faction !== 'outlaw') {
      var fac = cop.faction || (G.here && G.here.factionId) || null;
      if (fac) report(G, 'armament', { faction: fac, name: null }, hooks, 'concealed hardpoint seen by ' +
                      (cop.name || 'a patrol'), 0, !!s.silent);
    }
    return true;
  }

  /* How many people this hull can carry, and how many are aboard. Read off
   * the fitting rather than stored, so there is no way to be carrying
   * passengers you have nowhere to put. */
  function seatsOf(ship) { return (ship && ship.seats) || 0; }
  function passengersAboard(ship) { return (ship && ship.passengers) || 0; }
  function seatsFree(ship) { return Math.max(0, seatsOf(ship) - passengersAboard(ship)); }

  function firstFreeSlot(ship, type) {
    var map = fitMap(ship), keys = slotKeys(ship);
    for (var i = 0; i < keys.length; i++) {
      if (slotType(keys[i]) === type && !map[keys[i]]) return keys[i];
    }
    return null;
  }

  /* Bolt it on. Does no buying — money is buyOutfit's business. */
  function fitItem(ship, id, key) {
    var v = canFit(ship, id, key);
    if (!v.ok) return v;
    /* Store the CANONICAL id, not whatever alias was passed in, so a save
     * normalises forward the first time an old fit is touched. */
    fitMap(ship)[v.key] = EQUIPMENT[id].id;
    syncLegacy(ship);
    settleMilTank(ship);
    return { ok: true, key: v.key, item: EQUIPMENT[id] };
  }

  function unfitItem(ship, key) {
    var map = fitMap(ship), id = map[key];
    if (!id) return null;
    /* The last cruise drive stays: see CRUISE DRIVES. Replace it instead. */
    if (EQUIPMENT[id] && EQUIPMENT[id].kind === 'cruisedrive' && cruiseDrives(ship).length <= 1) return null;
    /* So does the slipspace drive: without one she cannot leave the
     * system (THE SLIPSPACE BAY). It is replaced, never sold off. */
    if (EQUIPMENT[id] && EQUIPMENT[id].slot === 'core') return null;
    delete map[key];
    syncLegacy(ship);
    settleMilTank(ship);
    return EQUIPMENT[id] || null;
  }

  /* The last drive that burns milfuel takes its tank with it (2026-11-09):
   * what was in the tank goes back into the hold, as cargo, rather than
   * vanishing or riding in a tank that is not there. Called on unfit AND
   * on fit, because a drive bought into a full bay overwrites the old one
   * in place (the trade-in) without ever unfitting it. */
  function settleMilTank(ship) {
    if (!ship || !((ship.milFuel || 0) > 0) || !Slip || !Slip.milFuelCap) return;
    var cap = Slip.milFuelCap(ship), over = ship.milFuel - cap;
    if (over <= 1e-9) return;
    ship.cargo = ship.cargo || {};
    ship.cargo.milfuel = (ship.cargo.milfuel || 0) + over;
    ship.milFuel = cap;
  }

  /* A refit is a haircut, not an investment. */
  var RESALE = 0.45;

  function sellFitted(G, key) {
    /* Taking a fitting OFF is a refit too: a large hull is worked on at a
     * shipyard and nowhere else (yardRefusal, below). */
    if (yardRefusal(G)) return 0;
    var item = unfitItem(G.ship, key);
    if (!item) return 0;
    var paid = Math.round((item.price || 0) * RESALE);
    G.ship.credits += paid;
    return paid;
  }

  /* ---- the legacy mirror -------------------------------------------------
   * Everything that already existed reads ship.gun, ship.turret,
   * ship.shield and ship.heatshield. Rather than chase those through
   * fireGun, updateTurret, the regen tick, screens.js and the save file, the
   * slot system keeps them in step after every change. The slots are the
   * truth; these four are a view that happens to be spelled the old way. */
  function syncLegacy(ship) {
    var list = fittedList(ship);
    var gun = null, turret = null, shield = null, heatshield = null;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'gun' && !gun) gun = it.id;
      else if (it.kind === 'turret' && !turret) turret = it.id;
      else if (it.kind === 'shield' && !shield) shield = it.id;
      else if (it.kind === 'heatshield' && !heatshield) heatshield = it.id;
    }
    ship.gun = gun;
    ship.turret = turret;

    var hadShield = !!ship.shield;
    ship.shield = shield;
    if (shield && !hadShield) ship.shieldHp = MODULES.shield.cap;   // arrives charged
    if (!shield) ship.shieldHp = 0;

    ship.heatshield = heatshield;
    ship.heatShed = heatshield ? MODULES.heatshield.shed : 0;

    /* The radiation filters, unioned (stellar.js reads ship.filters). A
     * fresh object each time, so pulling the laminate cannot leave a stale
     * `hard: true` behind. */
    var filters = {};
    for (var fl = 0; fl < list.length; fl++) {
      var fit = list[fl].item;
      if (fit.kind !== 'filter' || !fit.filters) continue;
      for (var fj = 0; fj < fit.filters.length; fj++) filters[fit.filters[fj]] = true;
    }
    ship.filters = filters;

    /* ---- and what the hab units did to the hold --------------------------
     * Derived here rather than tracked, for the reason every other derived
     * number in this file is: there is no way to be carrying passengers
     * without the berths to put them in, because both numbers are read off
     * the same fitted list every time anything changes.
     *
     * cargoCap is written from the HULL each time rather than decremented,
     * or pulling a hab unit would leave the hold eight tonnes short
     * forever and every save that ever carried one would drift. */
    var seats = 0, holdCost = 0;
    for (var hb = 0; hb < list.length; hb++) {
      var hit = list[hb].item;
      if (hit.kind !== 'hab') continue;
      seats += hit.seats || 0;
      holdCost += hit.hold || 0;
    }
    var hullNow = hullOf(ship);
    ship.seats = seats;
    /* A Crawler's cubes that hold station crates are not hold (2026-10-20,
     * construction.js): her freight is whatever containers are left. */
    var Cn = global.Construction;
    var crateHold = (Cn && Cn.isCrawler(ship)) ? Cn.crateCubes(Cn.aboard(ship)) * Cn.TONNES_PER_CUBE : 0;
    /* And the hold given up to extra hardpoints (HOLD INTO A HARDPOINT). */
    if (hullNow) ship.cargoCap = Math.max(0, hullNow.cargoCap - holdCost - crateHold - convHoldTotal(ship));
    /* Anybody aboard a ship that no longer has a berth for them is put off
     * at the next dock, not vaporised — but the count cannot exceed the
     * berths, or the manifest starts lying. */
    if (ship.passengers && seats <= 0) ship.passengers = 0;

    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(ship);
    return ship;
  }

  /* ---- migration ---------------------------------------------------------
   * Saves from before slots existed carry four flat fields. Old 'pulse'
   * becomes the Class 1 pulse it always was; old 'beam' becomes the Class 2
   * intermittent, which is where its 15-damage-per-shot behaviour actually
   * belongs on the new ladder. Nothing is charged and nothing is lost. */
  /* ---- what a hull leaves the yard carrying -------------------------------
   * ONE list, and it is one list because of a specific bug.
   *
   * A respawned ship and a brand-new one are the same ship, and they were
   * assembled by two pieces of code with no reason to agree: migrateFit
   * issued the kit, and stripForRespawn hand-wrote a fit map. When the cargo
   * scoop stopped being a property of having a hold and became a fitting,
   * only migrateFit learned about it — and migrateFit issues the kit ONLY
   * when `fit` is empty, which a respawned ship's never is.
   *
   * So every pilot who had ever died flew without a scoop. The symptom was
   * not "no scoop": it was that ROBBING SHIPS STOPPED WORKING. The freighter
   * dumps its hold exactly as it always did, and none of it can be picked
   * up — and the refusal speaks once every twelve seconds, so the obvious
   * conclusion is that piracy is broken rather than that you are missing a
   * 1,400 cr fitting nobody told you you had lost.
   *
   * The gun is first so it takes hardpoint0, which the yard tests assert. */

  /* ---- two lists, because they answer two different questions -----------
   *
   * HULL_STANDARD is what EVERY HULL COMES WITH. It is Astra's rule and it
   * is not the same as "what a new career starts with": a scoop is fitted
   * to every hull that leaves a yard, so buying a Peregrine gets you one the
   * same way buying a car gets you a spare wheel.
   *
   * Saleable all the same, and the two facts are not in tension — selling
   * it is a real choice with a real price, and the next hull you buy simply
   * arrives with one again. That is why migrateFit's early return has to
   * stay: a career that already has a fit map is left alone, so selling
   * STICKS instead of being quietly undone on the next load.
   *
   * STARTING_FIT is what a BRAND-NEW SHIP carries — the standard gear plus
   * the starter gun. The gun is emphatically not standard-with-every-hull:
   * issuing one per purchase would make hull-buying a gun printer.
   *
   * Splitting them fixed a second instance of the same bug. buyHull only
   * ever replanned the gear you already had onto the new hull, so a pilot
   * who had sold their scoop and then bought a hull got a hull with no
   * scoop — which under the rule above is wrong, and fails in exactly the
   * silent way the respawn bug did. */
  var HULL_STANDARD = ['cargoscoop', 'cruise1'];
  var STARTING_FIT = ['phpulse'].concat(HULL_STANDARD);

  /* ---- THE DEFAULT OUTFIT (2026-10-20) ------------------------------------
   * Astra: every hull gets "a cost to build, to buy and what the default
   * outfitting is", and asked what the two prices mean: "Build = bare,
   * Buy = outfitted". So a hull has two prices:
   *
   *   BUILD  `price`: the bare hull, commissioned at a shipyard and
   *          handed over days later, fitted with whatever you put on the
   *          order sheet (and HULL_STANDARD, which every hull gets).
   *   BUY    buyPrice(): off a floor today, with the outfit below in the
   *          price at nine tenths of list, as a package.
   *
   * This is not the gun printer the STARTING_FIT note warns about: the gear
   * is paid for, at nearly full price. The lists are the maker's own fit —
   * what the traffic class flies, roughly — and every one is checked to fit
   * its hull's slots, mass and power (combat.test). */
  var HULL_STOCK = {
    talon:     ['phpulse'],
    dart:      ['phint', 'phint'],
    peregrine:   ['phint', 'phint', 'shield'],
    mule:      ['phpulse', 'shield', 'tradescan'],
    wren:      ['heatshield'],
    bollard:   ['phpulse', 'shield', 'hullscan'],
    samaritan: ['phpulse', 'habunit', 'shield', 'hullscan'],
    sump:      ['phpulse', 'shield'],
    longhaul:  ['phint', 'phint', 'shield', 'reactor1', 'tradescan'],
    tanker:    ['phint', 'phint', 'shield', 'reactor1'],
    cutter:    ['pipulse', 'pipulse', 'piint', 'piint', 'shield', 'reactor2', 'combatscan'],
    meridian:  ['phint', 'phint', 'habunit', 'habunit', 'habunit', 'shield', 'reactor1'],
    leviathan: ['phint', 'phint', 'shield', 'reactor1', 'tradescan'],
    capital:   ['mupulse', 'mupulse', 'pibeam', 'pibeam', 'pibeam', 'pibeam',
                'shield', 'reactor3', 'combatanalyser'],
    crawler:   ['phint', 'shield', 'reactor1'],
    heavytug:      ['phpulse', 'shield', 'hullscan'],
    heavyshuttle:  ['heatshield', 'habunit'],
    trader:        ['phint', 'phpulse', 'shield', 'tradescan'],
    runner:        ['greyphint', 'greyphint', 'phpulse'],
    enforcer:      ['pipulse', 'pipulse', 'phint', 'shield'],
    enforcerheavy: ['piint', 'pipulse', 'pipulse', 'phint', 'shield'],
    fighter:       ['phint', 'phint'],
    carrier:       ['mupulse', 'mupulse', 'piint', 'piint', 'piint', 'piint',
                    'shield', 'reactor3', 'combatanalyser']
  };
  for (var stockHull in HULLS) HULLS[stockHull].stock = HULL_STOCK[stockHull] || [];

  /* Fit the default outfit into a ship's EMPTY slots — never over anything
   * already there, so gear moved across in a trade-in stays where it is
   * and the outfit only fills what is left. Returns what went in and what
   * it costs at the package share. */
  function fitStock(ship) {
    var h = hullOf(ship), added = [], cost = 0;
    if (!ship.fit) ship.fit = {};
    var list = (h && h.stock) || [];
    for (var i = 0; i < list.length; i++) {
      var it = EQUIPMENT[list[i]];
      if (!it) continue;
      var key = firstFreeSlot(ship, it.slot);
      if (!key) continue;
      if (!canFit(ship, it.id, key).ok) continue;
      ship.fit[key] = it.id;
      added.push(it.id);
      cost += Math.round((it.price || 0) * 0.9);
    }
    return { added: added, cost: cost };
  }

  /* A bare hull with only HULL_STANDARD bolted on — what the outfit is
   * fitted around, since the scoop and the cruise drive take their slots
   * first on every hull that leaves a yard. */
  function standardProbe(hullId) {
    var probe = { hullId: hullId, fit: {} };
    for (var i = 0; i < HULL_STANDARD.length; i++) {
      var it = EQUIPMENT[HULL_STANDARD[i]];
      var key = it && firstFreeSlot(probe, it.slot);
      if (key) probe.fit[key] = it.id;
    }
    return probe;
  }

  /* The floor price: the bare hull and her whole default outfit. */
  function buyPrice(hullId) {
    var h = HULLS[hullId];
    if (!h) return 0;
    return h.price + fitStock(standardProbe(hullId)).cost;
  }

  /* Fit anything on HULL_STANDARD that this ship is missing. Returns the
   * ids actually added, so a caller can say so rather than leaving the
   * player to notice.
   *
   * Additive and non-destructive: it never displaces something the player
   * paid for, and it never issues a second of anything already carried. */
  function addHullStandard(ship) {
    var added = [];
    for (var i = 0; i < HULL_STANDARD.length; i++) {
      var id = HULL_STANDARD[i];
      if (hasFitted(ship, id)) continue;
      var v = canFit(ship, id);
      var key = v.key || firstFreeSlot(ship, (EQUIPMENT[id] || {}).slot);
      if (key && !ship.fit[key]) { ship.fit[key] = id; added.push(id); }
    }
    /* Her size's slipspace drive, if the bay came across empty (THE
     * SLIPSPACE BAY) - reported with the rest, so the yard can say so. */
    var core = ensureSlipCore(ship);
    if (core) added.push(core);
    if (added.length) syncLegacy(ship);
    return added;
  }

  function hasFitted(ship, id) {
    var fit = (ship && ship.fit) || {};
    for (var k in fit) if (fit[k] === id) return true;
    return false;
  }

  /* Does this ship answer the challenge? Asked by the jump planner before
   * you commit and by the chart so it can say why a course is barred — one
   * function, so the warning and the refusal cannot disagree about what is
   * fitted. Reads the slots rather than a flag: there is no way to be
   * carrying one except by having bought and fitted it. */
  function hasTransponder(ship) {
    return hasFitted(ship, 'transponder') || hasFitted(ship, 'forgedtransponder');
  }

  /* WHICH one, because the difference is the whole of the Syndicate's
   * reward. Null when there is none. */
  function transponderKind(ship) {
    if (hasFitted(ship, 'transponder')) return 'issued';
    if (hasFitted(ship, 'forgedtransponder')) return 'forged';
    return null;
  }

  /* Will a forgery pass AT THIS STAR? Hashed off the star and the ship's
   * own registration, so it is a fact about a place rather than a dice
   * roll at the moment of jumping — the same answer every time you ask,
   * which is what lets the chart warn you before you commit.
   *
   * Two thirds, measured against nothing because there is nothing to
   * measure: it is the rate at which a forgery has to fail to be a
   * different object from the issued one and still be worth carrying. A
   * paper that worked nine times in ten would be the issued transponder
   * with extra words; one that worked half the time would be a coin. */
  var FORGED_PASS = 0.67;

  function forgedPasses(star, ship) {
    if (!star) return true;
    var R = global.RNG;
    if (!R || !R.hashString) return true;
    var reg = (ship && (ship.reg || ship.registration)) || 'unregistered';
    var h = R.hashString('forged|' + (star.id || star.name || '?') + '|' + reg);
    return (h % 1000) / 1000 < FORGED_PASS;
  }

  /* Does this ship's paperwork actually answer the challenge at this star?
   * One function, asked by the jump planner and by the chart, so the
   * warning and the refusal cannot disagree. */
  function transponderPasses(ship, star) {
    var kind = transponderKind(ship);
    if (!kind) return false;
    if (kind === 'issued') return true;
    return forgedPasses(star, ship);
  }

  /* Strip a ship back to that list. The hull must already be set: slot keys
   * are derived from it, so fitting before the hull is decided files the kit
   * against the wrong slots. */
  function applyStartingFit(ship) {
    ship.fit = {};
    ship.groups = {};
    for (var i = 0; i < STARTING_FIT.length; i++) {
      var id = STARTING_FIT[i];
      var v = canFit(ship, id);
      var key = v.key || firstFreeSlot(ship, (EQUIPMENT[id] || {}).slot);
      if (key) ship.fit[key] = id;
    }
    ensureSlipCore(ship);            // and her size's slipspace drive (THE SLIPSPACE BAY)
    ship.milFuel = 0;                // a tank went down with the old one, if she had one
    syncLegacy(ship);
    return ship;
  }

  function migrateFit(ship) {
    if (ship.fit && typeof ship.fit === 'object' && Object.keys(ship.fit).length) {
      /* Unlike the scoop, the drive is not a thing you may have sold: a
       * fit map from before drives existed simply has no drive slot, and
       * gets the Class 1 it was always flying on. */
      ensureCruiseDrive(ship);
      ensureSlipCore(ship);          // and the slipspace drive she always jumped on
      syncLegacy(ship);
      return ship;
    }
    ship.fit = {};
    var want = [];
    if (ship.gun) want.push(LEGACY_GUN[ship.gun] || ship.gun);
    if (ship.turret) want.push('turret');
    if (ship.shield) want.push('shield');
    if (ship.heatshield) want.push('heatshield');
    /* The rest of the starting kit — the cargo scoop today — issued once and
     * only here. This runs for a brand-new ship and for a save old enough to
     * have no fit map at all; a career that already has a fit map returned
     * above and is untouched, which is exactly what makes SELLING the scoop
     * stick. Last in the list so it can never displace something the player
     * actually paid for.
     *
     * Read off HULL_STANDARD, which is precisely "what every hull comes
     * with" and so is precisely what a migrating save should be given. It
     * used to walk STARTING_FIT skipping anything of kind 'gun', which
     * computed the same answer by subtraction — the gun comes from the
     * legacy field above instead. Naming the list directly means the two
     * cannot drift, and it stops a second standard fitting being added one
     * day and silently landing here as a free gun. */
    for (var si = 0; si < HULL_STANDARD.length; si++) {
      var extra = HULL_STANDARD[si];
      if (want.indexOf(extra) < 0) want.push(extra);
    }
    for (var i = 0; i < want.length; i++) {
      /* Deliberately forgiving: a legacy ship that would now be over budget
       * keeps its gear anyway. Confiscating something the player already
       * owns because the rules changed under them is the worst possible
       * first impression of a new system. */
      var v = canFit(ship, want[i]);
      var key = (v.key) || firstFreeSlot(ship, (EQUIPMENT[want[i]] || {}).slot);
      if (key) ship.fit[key] = want[i];
    }
    ensureSlipCore(ship);
    syncLegacy(ship);
    return ship;
  }

  /* Can everything currently bolted on move to `toHull`? Answers without
   * touching the ship, because buyHull has to be able to refuse the sale
   * before it takes any money. Returns the proposed fit map on success so
   * the caller can simply assign it. */
  function replanFit(ship, toHull) {
    var list = fittedList(ship);
    var probe = { hullId: toHull.id, fit: {} };
    /* Heaviest and hungriest first: a greedy pass that places the little
     * things first can wedge itself out of room for the big one. */
    list = list.slice().sort(function (a, b) {
      return (b.item.power || 0) - (a.item.power || 0);
    });
    /* Where each fitting ENDED UP, old slot key to new. A Peregrine's
     * hardpoint2 is a Talon's hardpoint1, so anything keyed by slot — fire
     * groups, so far — has to be carried across rather than left pointing
     * at a slot that has moved or stopped existing. */
    var moved = {};
    for (var i = 0; i < list.length; i++) {
      /* The standard slipspace drive is part of the spaceframe and stays
       * with the old hull; the new one arrives with her own (THE SLIPSPACE
       * BAY). A drive worth more than her standard one - military, or a
       * civil drive of a higher class - comes across instead. */
      var ci = list[i].item;
      if (ci.slot === 'core' && ci.slipKind === 'slipdrive' &&
          CORE_CLASSES.indexOf(ci.slipClass) <= CORE_CLASSES.indexOf(stockCoreClass(toHull))) continue;
      var v = canFit(probe, list[i].item.id);
      if (!v.ok) {
        return { ok: false, why: list[i].item.name + ' will not fit a ' +
                 toHull.name + ' — ' + v.why + (ci.slot === 'core' ? '; trade it for a smaller drive first' : '; sell it first') };
      }
      probe.fit[v.key] = list[i].item.id;
      moved[list[i].key] = v.key;
    }
    return { ok: true, fit: probe.fit, moved: moved };
  }

  /* Rewrite the group map through a replan's key mapping. Anything whose
   * slot did not survive is simply dropped — it is not on the ship any
   * more, so a trigger assignment for it would be a lie. */
  function remapGroups(ship, moved) {
    var old = groupMap(ship), next = {};
    for (var k in old) if (moved[k]) next[moved[k]] = old[k];
    ship.groups = next;
    return next;
  }

  /* What an NPC hull takes to crack, by class. Assigned lazily the first
   * time something hits it, so the generator never has to know combat
   * exists. */
  var NPC_HULL = {
    shuttle: 25, freighter: 55, tanker: 75, hauler: 40,
    police: 70, merc: 95, pirate: 80,
    liner: 110,          // big, soft, and full of people
    navy: 260,           // you do not crack one of these with a photon
    tender: 60,          // built to tow, not to take hits
    /* The catalogue's own figure for the hull (HULLS.capital.hullMax).
     * Missing from this table until 2026-12-16, which nobody saw because
     * no patrol was reading the table at all (see npcClass): a capital of
     * the line fell to the 50 every unknown hull gets, a shuttle's worth. */
    capital: 1500,
    /* THE POD A LOST SHIP OF YOURS LEAVES (shippod.js, 2026-12-28). The
     * design asks for "a few hull points". What decides the figure: the
     * smallest multiple of 5 that the heaviest single NPC shot does not
     * destroy outright, so the first hit is a warning and there is one
     * more cooldown to act in. Measured 2026-12-28 with
     * `node tools/measure-wingfight.js pod`, which reads the gun tables
     * below and prints the hits each needs (a pod has no shield, so a hit
     * is the gun's damage whole):
     *
     *   gun            dmg  cool s   10  15  20  25  30  35  40  45  50
     *   TRADER_GUN       2    2.2     5   8  10  13  15  18  20  23  25
     *   NPC_GUN          5    1.1     2   3   4   5   6   7   8   9  10
     *   POLICE_GUN       9    0.9     2   2   3   3   4   4   5   5   6
     *   SYNDICATE_GUN   11    0.85    1   2   2   3   3   4   4   5   5
     *   NPC_DRIVER      26    1.8     1   1   1   1   2   2   2   2   2
     *
     * The heaviest is the naval mass driver at 26, and 30 is the first
     * column in which its row reads 2. test/shippod.test.js pins the rule
     * against the tables, not this literal, so a heavier gun added later
     * fails there. Until 2026-12-28 nothing flew as an escape pod and it
     * had no row here (it would have had the 50 of an unknown hull). */
    escape_pod: 30
  };
  /* `heat` is spent as `heat * cooldown` per shot, the same arithmetic
     `fireGroup` uses on the player's guns — so a hostile holding down its
     trigger loads its hull at a rate you could work out from the dash if
     it were your ship. 5.5/s against a pirate's 18/s shed (base 18, see
     NPC_SHED.pirate) means a pirate firing flat out is nowhere near
     cooking on its own; what tips one over is somebody else's heat on
     top. */
  var NPC_GUN = { dmg: 5, range: 12, cooldown: 1.1, heat: 5, fx: 'pulse', look: 'photon' };

  /* The Syndicate's own enforcement wing — a `police`-kind patrol flying
   * under the outlaw flag, spawned by the same loop as any legitimate
   * faction's cops wherever the Syndicate holds ports of its own (see
   * buildPatrols in generate.js). It is not a raider: it patrols a beat
   * between two of the mob's own ports on a timetable, same as the law
   * anywhere else. "Unless you are high enough up with the Syndicate,
   * obviously their own enforcement wing uses the best possible tech they
   * can buy" — so its gun is built off the same numbers as the catalogue's
   * muon beam (see GUNS.syndbeam) rather than the flat NPC_GUN every other
   * patrol carries: roughly 2.9x NPC_GUN's DPS and half again its range.
   * A player who sees one of these is not being mugged, they are being
   * policed by an organisation with better hardware than the law usually
   * has. */
  var SYNDICATE_GUN = { dmg: 11, range: 18, cooldown: 0.85, heat: 9, fx: 'beam', look: 'muon' };
  /* THE MASS DRIVER IN THEIR HANDS (2026-11-02). Astra: "mass drivers are
   * a syndicate/navy only weapon." So the Syndicate's enforcement wing and
   * the navy — hunters included — carry one, and nobody else does. Their
   * slugs fly like yours (massdriver.js), led at where you will be with a
   * gunner's spread, so a ship that keeps changing its mind is hard to hit
   * — the first enemy fire in the game you can actually dodge. Half to the
   * shield, half through, the same as yours. 26 a round every 1.8 s:
   * still the strongest gun on any scanner (14.4/s against a muon beam's
   * 12.9 it replaced and a cutter's 10), a little under your own issue. */
  var NPC_DRIVER = { name: 'Mass driver', dmg: 26, range: 20, cooldown: 1.8, heat: 3,
                     kinetic: true, variety: 'kinetic', split: 0.5, vsShield: 1, vsHull: 1,
                     speed: 8, color: '#e8f0ff', fx: 'kinetic' };
  function carriesDriver(sp) {
    if (!sp || sp.defending) return false;
    return sp.kind === 'navy' || !!sp.hunter || (sp.kind === 'police' && sp.faction === 'outlaw');
  }

  /* THE LAW'S OWN GUN, and its missiles (Astra, 2026-10-18): the starting
   * ship could outrun any Mirven police, wanted and under fire, because
   * NPC_GUN (4.5 dps at best, and a hit chance that collapses at speed)
   * never got through a 40-point shield that refills. "They need to be
   * able to, or to be equipped with missiles." Both: a heavier, longer
   * gun that holds its aim better against a runner, and three missiles a
   * cruiser for a fugitive - fired when you are running or your shield
   * is still up. A police missile is slower than a Hawk and burns out
   * sooner, so running early from far out is a real escape and running
   * late from close in is not. */
  var POLICE_GUN = { dmg: 9, range: 16, cooldown: 0.9, heat: 7, fx: 'intermittent', look: 'proton' };
  var POLICE_MISSILE = { dmg: 34, accel: 0.05, life: 40, fuse: 0.09, speed0: 0.12,
                         range: 30, every: 18, rack: 3 };

  /* ---- merchantmen shoot back --------------------------------------------
   * Freighters used to carry no guns at all, which made robbing one a
   * chore rather than a decision: you closed, you demanded, and nothing
   * could happen to you. Now everything flies armed EXCEPT SHUTTLES.
   *
   * Deliberately feeble. A trader's gun is not meant to win — it is meant
   * to make a robbery cost you hull and time, so that the mercenary escort
   * is still worth hiring and a pirate still prefers the soft target. The
   * real defence is the second line below: a merchantman screams for help
   * in half the time an armed ship takes, because it has nothing better to
   * do with those seconds. That leans on the witness system already in
   * place rather than on damage, which is where this game's teeth are.
   *
   * A shuttle stays unarmed, and that is a role rather than a weakness —
   * it is the hull nobody scans twice, which is exactly what you want when
   * the cargo is a sabotage device. */
  var TRADER_GUN = { dmg: 2, range: 8, cooldown: 2.2, heat: 2, fx: 'pulse', look: 'popgun' };

  /* HOW AN NPC'S SHOT LOOKS (2026-11-01). NPC guns had no variety, so every
   * one of them was drawn the same way, and drawn badly: no birth time, a
   * 70 ms life, and so a stub a few percent of the way out of the barrel
   * that was gone before it had flown. Now each gun names its delivery the
   * way the catalogue lasers do (as `fx`, see below) — a pirate's and a freighter's popgun fire
   * pulse bolts, the law fires bursts, the Syndicate's enforcers the muon
   * beam their scanner line already called it — and the navy, hunters
   * included, fires a beam: you should know at a glance it is not a cutter.
   * PURELY the picture. Damage, range and cadence stay the gun's own. */
  var SHOT_FX_S = 0.62;          // a bolt's life on screen: flight, strike, sparks
  var BEAM_FX_S = 0.42;          // a beam's, which is lit the whole time
  function npcShotVariety(sp, gun) {
    if (sp && (sp.hunter || sp.kind === 'navy')) return 'beam';
    /* `fx`, NOT `variety`: an NPC gun's `variety` would be read by the
     * thermal split in damagePlayer (THERMAL_SHARE) and quietly change what
     * a hit does to you. This is a picture, so it gets its own name. */
    return (gun && gun.fx) || 'pulse';
  }
  /* AND WHICH GUN IT IS, TO LOOK AT (2026-12-31, shotlook.js). The delivery
   * above says bolt, burst or beam; this says whose. Each NPC gun row names
   * its own `look` - a pirate's photon pulse, the law's two-tube proton
   * burst, the Syndicate's muon beam, a freighter's popgun - and the navy's
   * beam, hunters included, is the lance, for the reason given above.
   * `look`, like `fx`, is a name nothing in the damage path reads. */
  function npcShotLook(sp, gun) {
    if (sp && (sp.hunter || sp.kind === 'navy')) return 'lance';
    return global.ShotLook ? global.ShotLook.id(gun) : '';
  }
  /* `opt` (2026-11-02, the take-off streak): { src, t, fromVel }. BOTH ENDS
   * OF AN NPC'S TRACER ARE LIVE, the same correctness condition the
   * player's own beams have had since the 25x-warp fan. Until today an NPC
   * shot froze `from` and `to` at the instant of firing, in absolute space —
   * harmless while it lived 70 ms, and a disaster once the weapons pass
   * gave it 0.62 s to fly: a ship climbing off Unysh IV b with a cutter on
   * her saw its bolts drawn where both ships HAD been, kilometres away
   * (measured: 3.1 km a frame, the moon's own orbital speed, 30 km by the
   * end of a bolt's life) — Astra's long white-blue bar, detached behind
   * the hull. So: `src` is the shooter's live body and the target is the
   * target's (the player's own ship when it is you), and the drawing reads
   * their positions now. For a muzzle with no live body (a station
   * battery) `fromVel` and `t` let the frozen point ride along with the
   * fight's frame instead of being left in absolute space. */
  function shotFx(from, to, target, color, variety, now, miss, opt) {
    var v = variety || 'pulse';
    var o = opt || {};
    return { from: from, to: to, target: target || null, color: color, variety: v,
             born: now, until: now + (v === 'beam' ? BEAM_FX_S : SHOT_FX_S), miss: !!miss,
             src: o.src || null, t0: o.t, fromVel: o.fromVel ? V.clone(o.fromVel) : null,
             toVel: o.toVel ? V.clone(o.toVel) : null,
             /* Whose gun it is to look at, and how spent it is on arrival
              * (shotlook.js, 2026-12-31). Absent, it is drawn as it always
              * was. */
             look: o.look || '', falloff: o.falloff || 0, reach: o.reach || 0 };
  }
  /* A rescue tender is unarmed for the same reason an ambulance is: what
   * protects it is that shooting one is unthinkable and expensive, not
   * that it can shoot back. See BOUNTY.killTender. */
  /* And an escape pod (2026-12-28, shippod.js): the pod of a ship of yours
   * that was lost is a ship in the patrols, and it has no gun. */
  var UNARMED_CLASSES = { shuttle: true, tender: true, escape_pod: true };

  /* WHICH TABLE ROW A SHIP IS (2026-12-16). Every per-class table in this
   * file - NPC_HULL, NPC_SHIELD, NPC_SHED, UNARMED_CLASSES, NEVER_DISABLED -
   * is keyed by class, and was read as `spec.cls`. A trade ship's spec has
   * one, from its route. A PATROL'S DOES NOT: generate.js builds each one
   * from a class spec ({ cls: 'police' }, { cls: 'capital' }) and writes the
   * record with `kind` alone, and sim.js copies kind into `cls` on the live
   * state only - while combat is handed the record. So every patrol in the
   * game missed every row: police, pirates, mercs and the Navy all flew 50
   * hull and no shield, a capital could have its drive shot out, and an
   * unarmed rescue tender was counted as armed. Measured on kawartha before
   * the fix: hullMax 50 for all eight patrol kinds. The other readers
   * (render.js, boarding.js, npc.js) already said `cls || kind`; this is
   * combat catching up, and it changes nothing for a ship that has a cls. */
  function npcClass(spec) { return (spec && (spec.cls || spec.kind)) || ''; }

  var DISTRESS_DELAY_ARMED = 10;   // a warship backs itself for a while
  var DISTRESS_DELAY_CIVIL = 5;    // a freighter calls the moment it is hit

  /* A SHIP OF YOURS ON YOUR WING IS ARMED BY HER FIT (2026-12-28, Follow
   * me stage 2). Her cls is her hull's mesh, so the table below called a
   * Samaritan with a gun fitted unarmed and a stripped warship armed.
   * wing.js settles `armed` from her fit when it lifts her, and that is
   * the answer for a follower; no table is asked. */
  function isArmedNpc(spec) {
    if (!spec) return false;
    if (spec.follower) return !!spec.armed;
    return !UNARMED_CLASSES[npcClass(spec)];
  }

  function distressDelayFor(spec) {
    if (!spec) return DISTRESS_DELAY_ARMED;
    var civil = spec.kind === 'trader' || UNARMED_CLASSES[npcClass(spec)];
    return civil ? DISTRESS_DELAY_CIVIL : DISTRESS_DELAY_ARMED;
  }

  /* ---- a distress call is a SIGNAL, not a bounty timer -------------------
   * `distressAt` has existed since the law did, and until now the word was
   * a lie: the timer expired, `report()` added a bounty, and nothing in the
   * universe had heard anything. No line on the comms, no position, no
   * responder, no way to answer one. It was an accounting delay wearing the
   * name of a scream.
   *
   * A call is now an entry in `G.distress`, and it carries what a real one
   * would: who is transmitting, their registration, where they are, what is
   * happening to them, and when the transmission lapses. Everything that
   * reads it — the comms list, the message log, the responder dispatch —
   * reads THAT, so there is one account of what is being broadcast and the
   * panel cannot disagree with the world.
   *
   * Phase 13's rule governs every line of it: EVERY LINE MUST BE TRUE. A
   * call names a ship that exists, at a position it is really at, about a
   * thing that really happened to it.
   *
   * Two sources, and today they are asymmetric in a way worth writing down:
   *
   *   A VICTIM'S SQUAWK, when the clock started by `crime()` runs out. In
   *   this build the player is the only thing that can attack anybody, so
   *   in practice this is the sound of the law being told about YOU. That
   *   is not a limitation of the feature — it is the sound the mechanic
   *   should make from the attacker's side, and the window before it is the
   *   hush window the whole witness economy is built in.
   *
   *   A MAYDAY of the player's own, which is the half that closes a real
   *   dead end: out of reaction mass, `main.js` said "Docking refills it
   *   free" to somebody who cannot dock. Now you can ask for help, and
   *   choose what kind.
   *
   * What does NOT exist yet is a third party in trouble that you could fly
   * to and rescue, because no NPC can attack another NPC — `damageNpc` has
   * no caller but the player's own guns. `answerDistress` below is written
   * and tested against a victim/attacker pair that nothing currently
   * produces; it lights up the day Phase 9 lands, and it is deliberately
   * not pretending to work before then.
   *
   * (That paragraph is history, kept for what it says about why
   * `answerDistress` was written first. It stopped being true on
   * 2026-10-31, when NPC aggression gave `damageNpc` a `by` and ships
   * began to fire on each other (damageNpcBy, aggression.js), and again on
   * 2026-12-28, Follow me stage 2: a ship on your wing fires on the ship
   * attacking you, that ship fires back at her, and a ship that came to
   * kill you can fire on the pod of a ship of yours it destroyed
   * (wingfight.js, shippod.js).) */

  /* Two lifetimes, because the two kinds of call are different objects.
   *
   * A SQUAWK is news: somebody is being shot at over there. It is worth
   * hearing for as long as the fight plausibly lasts and then it is stale,
   * so ninety seconds.
   *
   * A MAYDAY is a request, and it has to outlive the answer or the whole
   * feature is a lie. The first build used ninety seconds for both and the
   * arithmetic caught it immediately: the nearest cutter was 34 million km
   * away — eighteen honest hours at a patrol's real acceleration — and the
   * beacon would have lapsed while it was still accelerating. A beacon
   * transmits until somebody arrives or the batteries go; `until` is
   * therefore stretched to cover the responder's own ETA. Being stranded a
   * long way from help stays the punishment, and time compression is how
   * you serve it. */
  var DISTRESS_LIFE = 90;          // s — a squawk about a fight
  var MAYDAY_LIFE = 3600;          // s — a request, floor of one hour
  var MAYDAY_MARGIN = 600;         // s of grace past the quoted arrival
  var DISTRESS_MAX = 8;            // never hoard more than this
  /* Whose problem is it. A mayday says what it wants, because "help" is
   * not one service: a tender brings fuel and a tow, security brings guns.
   * Asking the wrong one is a real mistake and the game should let you. */
  var HELP_TENDER = 'tender';
  var HELP_SECURITY = 'security';

  function distressList(G) {
    if (!G.distress) G.distress = [];
    return G.distress;
  }

  /* Position of whatever is transmitting, at the moment it transmits. A
   * call is a recording, not a tracker — it says where the ship WAS, which
   * is what a real distress beacon tells you and what makes arriving late
   * a thing that can happen. */
  function sceneOf(spec, G) {
    if (spec && spec.live && spec.live.pos) return V.clone(spec.live.pos);
    if (spec && spec.pos) return V.clone(spec.pos);
    return V.clone(G.ship.pos);
  }

  function pushCall(G, call) {
    var list = distressList(G);
    /* One call per transmitter. A ship being shot repeatedly updates its
     * own call rather than filling the band with duplicates of itself. */
    for (var i = 0; i < list.length; i++) {
      if (list[i].from === call.from) {
        call.answeredBy = list[i].answeredBy || null;
        list[i] = call;
        return call;
      }
    }
    list.push(call);
    while (list.length > DISTRESS_MAX) list.shift();
    return call;
  }

  /* A victim's squawk reaching the air. Called where the timer fires, so
   * silencing the victim first still silences the call — that doctrine is
   * older than this feature and nothing here weakens it. */
  function broadcastDistress(sys, G, t, spec, kind, hooks) {
    var call = pushCall(G, {
      from: spec.id || ('spec' + (spec.name || '?')),
      name: spec.name || 'Unidentified',
      reg: spec.reg || null,
      cls: spec.className || spec.cls || 'ship',
      faction: spec.faction || null,
      kind: kind || 'assault',
      mine: false,
      want: HELP_SECURITY,          // a ship under attack wants guns
      pos: sceneOf(spec, G),
      at: t,
      until: t + DISTRESS_LIFE,
      answeredBy: null,
      victim: spec                  // live reference; not saved, see save.js
    });
    if (hooks && hooks.say) {
      hooks.say('MAYDAY — ' + call.name + (call.reg ? ' (' + call.reg + ')' : '') +
                ' is transmitting: ' + offenceWord(kind), 6);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return call;
  }

  function offenceWord(kind) {
    return kind === 'demand' ? 'being held up'
         : kind === 'kill' || kind === 'killPolice' || kind === 'killNavy' ||
           kind === 'killLiner' || kind === 'killTender' ? 'destroyed'
         : 'under attack';
  }

  /* ---- the player's own call ---------------------------------------------
   * `want` decides who is being asked, and the two are genuinely different
   * services rather than a flavour string: a tender carries fuel and a tow
   * and no guns, security carries guns and will not give you a litre of
   * anything. Calling for the wrong one wastes the time it takes them to
   * arrive, which is the correct punishment for not thinking. */
  function mayday(sys, G, t, want, hooks) {
    want = want === HELP_TENDER ? HELP_TENDER : HELP_SECURITY;
    var s = G.ship;
    if (s.docked || s.landed) {
      return { ok: false, why: 'you are already berthed — walk to the desk' };
    }
    /* A STRANDED SHIP ASKING FOR A TENDER is the rescue, by whichever door
     * it is asked through — one machinery, so the manual call and the
     * automatic one cannot quote different boats. */
    if (want === HELP_TENDER && stranded(G)) {
      if (G.rescue) return { ok: true, call: null, responder: null, text: G.rescue.text };
      var rr = startRescue(sys, G, t, hooks);
      if (!rr.ok && hooks && hooks.say) hooks.say('MAYDAY — ' + rr.why + '.', 7);
      return { ok: rr.ok, why: rr.why, call: rr.call || null, responder: rr.responder || null, text: rr.text };
    }
    var call = pushCall(G, {
      from: 'player',
      name: s.shipName || 'this ship',
      reg: s.reg || null,
      cls: 'own ship',
      faction: null,
      kind: maydayReason(G),
      mine: true,
      want: want,
      pos: V.clone(s.pos),
      at: t,
      until: t + MAYDAY_LIFE,
      answeredBy: null,
      victim: null
    });
    var res = dispatchResponder(sys, G, t, call, hooks);
    /* Keep transmitting until they get here. Set AFTER the dispatch,
     * because the ETA is what decides how long the beacon has to last. */
    if (call.etaAt) call.until = Math.max(call.until, call.etaAt + MAYDAY_MARGIN);
    if (hooks && hooks.say) {
      hooks.say('MAYDAY transmitted — ' +
                (want === HELP_TENDER ? 'requesting a fuel tender' :
                                        'requesting security') +
                '. ' + res.text, 7);
    }
    if (hooks && hooks.sound) hooks.sound(res.responder ? 'click' : 'warn');
    return { ok: true, call: call, responder: res.responder, text: res.text };
  }

  /* What the player is actually in trouble with, read off the ship rather
   * than asked for. A mayday that made you pick your own emergency from a
   * menu would be a form, not a distress call. */
  function maydayReason(G) {
    var s = G.ship;
    if (!(s.thrusterFuel > 0.001)) return 'stranded';
    if (s.hullHp <= 25) return 'critical';
    if (!(s.fuel > 0.001)) return 'nofuel';
    return 'assistance';
  }

  function maydayWord(kind) {
    return kind === 'stranded' ? 'out of reaction mass'
         : kind === 'critical' ? 'hull critical'
         : kind === 'nofuel'   ? 'out of jump fuel'
         : 'requesting assistance';
  }

  /* ---- answering somebody else's ----------------------------------------
   * DORMANT BY CONSTRUCTION. Nothing in this build can attack an NPC but
   * the player, so no third-party victim exists to rescue. This is written
   * against the pair Phase 9 will produce and tested directly, because the
   * alternative — leaving it out — means the day pirates start hunting
   * traders the reward path gets invented in a hurry.
   *
   * The reward deliberately spends systems that already exist: standing
   * with the victim's flag, and the victim itself becomes a witness FOR
   * you. A ship whose life you saved is exactly the witness the hush
   * economy would otherwise have to be bribed into being. */
  var RESCUE_STANDING = 8;

  function answerDistress(sys, G, t, call, hooks) {
    if (!call) return { ok: false, why: 'no such call' };
    if (call.mine) return { ok: false, why: 'that is your own call' };
    if (call.answeredBy) return { ok: false, why: 'already answered' };
    /* NO LONGER DORMANT. A captain's own mayday off the schedule in
     * messages.js — a real trader adrift, or a pirate pretending to be one
     * — answers through its own path, because the reward is the captain's
     * gratitude (and the danger is the pirate's intercept), not a victim
     * spec the law already knows about. */
    if (call.npc && global.Messages) return global.Messages.answerNpcCall(sys, G, t, call, hooks);
    var reach = V.dist(G.ship.pos, call.pos);
    if (reach > WITNESS_RANGE) {
      return { ok: false, why: 'too far from the scene to be any use' };
    }
    call.answeredBy = 'player';
    if (call.faction && global.Missions) {
      global.Missions.bumpStanding(G, call.faction, RESCUE_STANDING);
    }
    /* The rescued ship will speak for you. `vouches` is read by the
     * witness code the same way `sealed` is — a fact about a specific act,
     * not a permanent licence. */
    /* An object, not the bare timestamp. `vouchesFor = t` looks tidier and
     * is a trap: t is 0 at the start of a career, so the first rescue you
     * ever perform would be read as no rescue at all by every `if
     * (spec.vouchesFor)` downstream. The test caught it on the first run. */
    if (call.victim) call.victim.vouchesFor = { at: t, faction: call.faction || null };
    /* And the captain in the chair will greet you as the one who came.
     * The public record counts it too — "they say you pull stranded ships
     * out of the dark" is what strangers hear. */
    if (global.Captains) {
      global.Captains.bumpRecord(G, 'rescues', 1, { sys: sys, ship: call.victim, t: t });
      if (call.victim) {
        global.Captains.record(G, sys, call.victim, 'answered', t, { hull: G.ship && G.ship.bornId });
        /* And she owes you one (favours.js). */
        if (global.Captains.addDebt) global.Captains.addDebt(G, sys, call.victim, 1, t, 'you answered her');
      }
    }
    if (hooks && hooks.say) {
      hooks.say(call.name + ': "We will not forget this."', 6);
    }
    return { ok: true, standing: RESCUE_STANDING, faction: call.faction };
  }

  /* ---- who comes ---------------------------------------------------------
   * A call with nobody to hear it is the most important case to get right,
   * because it is the one the frontier is made of. Asking for a tender in
   * a system that has none must SAY SO — the refusal-carries-a-reason rule
   * applies to a silence as much as to a button.
   *
   * Eligibility is by kind, and the two services do not substitute for one
   * another: a cutter will not tow you and a tender will not shoot anybody.
   * Whoever is picked is simply the nearest of the right sort. */
  /* A quoted wait nobody can read is not a quote. Eighteen hours expressed
   * as "1107 min" is arithmetic being shown its work at the reader. */
  function fmtEta(s) {
    if (s < 90) return Math.max(1, Math.round(s)) + ' s';
    if (s < 5400) return Math.round(s / 60) + ' min';
    var h = s / 3600;
    return (h < 10 ? h.toFixed(1) : Math.round(h)) + ' h';
  }
  function fmtKm(d) {
    if (d < 1000) return d.toFixed(0) + ' km';
    if (d < 1e6) return (d / 1000).toFixed(0) + ' thousand km';
    return (d / 1e6).toFixed(1) + ' million km';
  }

  /* Rescue comes from two places and the player does not have to know the
   * org chart. A TUG belongs to a berth and never leaves it; a TENDER
   * belongs to a capital ship and goes where the capital goes. Asking for
   * help finds whichever exists, which is what makes "is anyone coming?"
   * a question about what is actually in this sky.
   *
   * Security is unchanged: cutters and warships, never a rescue craft. */
  function eligibleResponder(spec, want) {
    if (!spec || spec.dead) return false;
    if (want === HELP_TENDER) return spec.kind === 'tender' || spec.kind === 'tug';
    return spec.kind === 'police' || spec.kind === 'navy';
  }

  function dispatchResponder(sys, G, t, call, hooks) {
    var patrols = (sys && sys.patrols) || [];
    var best = null, bestD = Infinity;
    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      if (!eligibleResponder(sp, call.want)) continue;
      /* A patrol already on its way to something else is not available;
       * one responder per call, one call per responder. */
      if (sp.respondTo && sp.respondTo !== call.from) continue;
      var st = sp.live ? sp.live : (global.Sim.patrolState ? global.Sim.patrolState(sp, sys, t) : null);
      if (!st || !st.pos) continue;
      var d = V.dist(st.pos, call.pos);
      if (d < bestD) { best = sp; bestD = d; }
    }

    if (!best) {
      /* Say WHY nobody is coming, not just that nobody is. The two rescue
       * services have different homes, so their absence means two
       * different things about where you are, and a pilot who learns that
       * has learned something about the map. */
      var none = call.want === HELP_TENDER
        ? 'No tug at any port here, and no capital to launch a tender. Nobody is coming.'
        : 'No patrol is flying here. Nobody is coming.';
      return { responder: null, text: none };
    }

    /* The responder is given the SCENE, not the player. Today those are the
     * same point, because the player is the only thing that can be in
     * trouble or cause it — but writing it as a position is what lets a
     * Phase 9 pirate hold up a freighter on the far side of a moon and have
     * the cutter go THERE. */
    best.mode = 'respond';
    best.modeSince = 0;
    best.respondTo = call.from;
    best.respondPos = V.clone(call.pos);
    call.answeredBy = best.id;

    /* Honest ETA off the responder's own acceleration: constant-accel to
     * the midpoint, flip, decelerate — the same t = 2*sqrt(d/a) the
     * timetable is built from, so the number quoted is the number flown. */
    var eta = 2 * Math.sqrt(Math.max(0, bestD) / Math.max(1e-6, best.accel || 0.01));
    call.etaAt = t + eta;
    return {
      responder: best,
      text: best.name + ' is answering — ' + fmtKm(bestD) + ' out, ' +
            fmtEta(eta) + '.' +
            (eta > 3 * 3600 ? '  Settle in.' : '')
    };
  }

  /* Hand a responder back to its own life. Its rail was never touched —
   * `respondPos` and `mode` are the whole of the state — so letting go is
   * deleting two fields and the patrol resumes its timetable. */
  function releaseResponder(sys, call) {
    var patrols = (sys && sys.patrols) || [];
    for (var i = 0; i < patrols.length; i++) {
      if (patrols[i].respondTo === call.from) {
        patrols[i].respondTo = null;
        patrols[i].respondPos = null;
        patrols[i].respondVel = null;
        if (patrols[i].mode === 'respond') patrols[i].mode = null;
      }
    }
  }

  /* Expiry, and nothing else. A call is a recording with a lifetime; it
   * does not chase anybody and it does not tick. */
  function updateDistress(sys, G, t, hooks) {
    var list = G.distress;
    if (!list || !list.length) return;
    var keep = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (t >= c.until) {
        if (c.mine && !c.answeredBy && hooks && hooks.say) {
          hooks.say('Your mayday has lapsed — nobody came.', 6);
        }
        /* Release whoever was answering it, or a cutter spends the rest of
         * the game station-keeping over an empty patch of sky. */
        releaseResponder(sys, c);
        continue;
      }
      /* THE SCENE IS WHERE THE TRANSMITTER IS NOW (2026-12-12 frozen-point
       * hunt; sim.js 'respond' has the measurements). Your own call follows
       * your ship, a victim's follows the victim while she lives - the way
       * messages.js and upkeep.js already keep their callers' positions -
       * and whoever is answering is told where that is and how fast it is
       * moving. A caller who is gone leaves the last place she was. */
      var src = c.mine ? (G.ship && !G.ship.docked && !G.ship.landed ? G.ship : null)
                       : (c.victim && !c.victim.dead && c.victim.live) || null;
      if (src && src.pos) {
        c.pos = V.clone(src.pos);
        var pats = (sys && sys.patrols) || [];
        for (var k = 0; k < pats.length; k++) {
          if (pats[k].respondTo !== c.from || !pats[k].respondPos) continue;
          pats[k].respondPos = V.clone(src.pos);
          pats[k].respondVel = V.clone(src.vel || V.zero());
        }
      }
      keep.push(c);
    }
    G.distress = keep;
  }

  /* ---- THE RESCUE TENDER ---------------------------------------------------
   * The rule, from claude/rescue-tender.md: if the reaction-mass tank runs
   * dry in flight, a tender comes to the player. Criminal status, warrants
   * and standing do not matter. The only refusal is a career that has EVER
   * killed a tender — `G.tenderKills`, saved, reset on a new game — because
   * the one hull whose only defence is that everybody agrees not to shoot it
   * does not fly toward the one pilot who did.
   *
   * WHY THIS EXISTS. The mayday above dispatched a responder and then left
   * it on its timetable, where the live steering only ever reaches a ship
   * inside WAKE_RANGE — three thousand kilometres. A tender answering from
   * thirty million never arrived, and the save it was answering could not
   * continue. That was the dead end unfinished.md called "a save that cannot
   * continue", and it was the only one.
   *
   * HOW SHE FLIES. A timestamped rail (Sim.rescueRailState): a 90 s
   * scramble, a flip-and-burn transit t = 2·sqrt(d/a) at the tender's own
   * acceleration, aimed at where the stranded hull IS rather than where it
   * was, ending RESCUE_HANDOFF short with velocity matched. There Combat
   * lifts her into the live steering — the same closed-loop, gravity-aware
   * substepped controller every woken NPC uses — with mode `rescue`, which
   * holds a hose-length off the player and matches the drift. Six seconds
   * alongside and the tanks are filled. Astra: "it needs to fill your jump
   * fuel and reaction mass" — BOTH, because a ship that can move but cannot
   * leave the system is the next dead end along.
   *
   * WHO COMES. The system's own tender or tug if it has one, nearest first
   * (eligibleResponder, as before). A system with neither gets a temporary
   * boat from the nearest docking port — a spec on a `port` rail, added to
   * the patrol list for the job and removed when it is done or called off,
   * so a frontier system is not a death sentence and does not permanently
   * acquire a rescue service it never had.
   *
   * MONEY. Priced by WHO ANSWERS — see `rescueRate` — and a pilot who
   * cannot cover it is towed anyway and carries a lien (see the lien
   * section). The fee is said out loud so it lands in the ledger.
   *
   * SAVED. `G.rescue` carries the timestamps and the responder's id, and
   * `restoreRescue` re-attaches them to the spec (or rebuilds the temporary
   * boat) on the first frame after a load, so the ETA quoted before a
   * reload is the ETA flown after it. */
  /* ---- what it costs, and who is charging -------------------------------
   *
   * PRICED ON CREW TIME, NOT DISTANCE, and that is measured. Distance to the
   * nearest boat across forty seeds, sampled from every port: median 43 Mkm,
   * p90 694 Mkm, worst 4,779 Mkm — and ~0 at the first quartile, because
   * tugs live AT ports. A linear rate over a spread that wide is unusable:
   * at a mere 20 cr/Mkm the worst case bills 95,574 cr, which against a
   * median full-hold sale of 4,898 cr is a debt that can never be cleared —
   * a soft game over wearing an invoice.
   *
   * So you pay for the hours, not the kilometres, using the same
   * brachistochrone `startRescue` already flies: 2*sqrt(d/accel). That is
   * sublinear by construction and it is what a harbour would actually bill.
   * Measured: median 26.7 crew hours, p90 106.7, worst 280.1. At 25 cr/h
   * over a 500 cr call-out that is a median bill of 1,167 cr, p90 3,169 and
   * a galactic worst of 7,502 — one to eight sales under the lien's cut.
   * Felt every time, survivable every time.
   *
   * WHO ANSWERS SETS THE RATE, which is the whole of the mechanic:
   *
   *   - A PORT TUG is a business. Call-out, crew hours, and a rate on your
   *     all-up mass, because towing a laden freighter is more work than
   *     towing an empty scout.
   *   - A FACTION NAVY TENDER is free. A warship's tender exists to pull
   *     people out of the dark and billing for it would make the navy a
   *     firm. It is not free of consequence: waste one and it costs you
   *     standing with that flag, which is the right currency — you spent
   *     their goodwill, not their money.
   *   - THE SYNDICATE prices your cargo on the way in. Three times a
   *     harbour's rate plus a quarter of what your hold is worth, because a
   *     salvage crew alongside a dead hull is the strongest negotiating
   *     position in the game and they know it. The quote is the threat. */
  var RESCUE_CALLOUT = 500;        // cr — somebody got out of bed
  var RESCUE_PER_HOUR = 25;        // cr per crew hour (measured, above)
  var RESCUE_PER_TONNE = 3;        // cr per tonne all-up
  var SYNDICATE_MULT = 3;          // they are not a charity
  var SYNDICATE_HOLD_CUT = 0.25;   // ...and they read your manifest
  var RESCUE_WASTE_STANDING = -3;  // calling a warship out for nothing

  /* What the hold would fetch at base prices. Not a market valuation — the
   * Syndicate is not quoting you the best price in the system, they are
   * eyeballing the manifest. Base value is exactly that eyeball. */
  function holdBase(G) {
    var Eco = global.Economy, cargo = (G.ship && G.ship.cargo) || {}, sum = 0;
    if (!Eco || !Eco.BY_ID) return 0;
    for (var cid in cargo) {
      if (!Object.prototype.hasOwnProperty.call(cargo, cid)) continue;
      var good = Eco.BY_ID[cid];
      if (good && good.base > 0) sum += good.base * (cargo[cid] || 0);
    }
    return sum;
  }

  /* The quote. Returned as an object rather than a number so the caller can
   * print WHY it costs what it costs — a bill with no breakdown is the same
   * failure as a greyed button with no reason. */
  function rescueRate(spec, G, dist) {
    var s = G.ship;
    var hours = (2 * Math.sqrt(Math.max(0, dist || 0) /
                               Math.max(1e-6, spec.accel || 0.01))) / 3600;
    var mass = Math.max(0, s.mass || 0);
    var commercial = RESCUE_CALLOUT +
                     Math.round(RESCUE_PER_HOUR * hours) +
                     Math.round(RESCUE_PER_TONNE * mass);

    /* A warship's own boat. `outlaw` is checked first because the Syndicate
     * flagship launches a tender too and it is emphatically not this. */
    if (spec.kind === 'tender' && !spec.outlaw && !spec.temporary && spec.faction) {
      return { fee: 0, free: true, who: spec.name, operator: 'navy',
               hours: hours,
               note: 'no charge — a navy tender does not bill for a life' };
    }
    if (spec.outlaw) {
      var cut = Math.round(SYNDICATE_HOLD_CUT * holdBase(G));
      return { fee: commercial * SYNDICATE_MULT + cut, free: false,
               who: spec.name, operator: 'syndicate', hours: hours, holdCut: cut,
               note: 'salvage terms' + (cut > 0
                 ? ' — and they have read your manifest'
                 : ' — your hold is empty, which is the only mercy here') };
    }
    return { fee: commercial, free: false, who: spec.name, operator: 'harbour',
             hours: hours,
             note: Math.round(hours) + ' h of crew time, ' +
                   Math.round(mass) + ' t all-up' };
  }

  /* ---- a transfer, or a tow ----------------------------------------------
   *
   * Two services, and the player picks. A TRANSFER fills the tanks where you
   * float: cheap, and it leaves you exactly where your mistake left you. A
   * TOW hauls you and your hull to a port you choose: dearer, and it is the
   * only one of the two that answers a dead hull or a decaying orbit.
   *
   * The choice is offered while the boat is still inbound rather than when
   * it is alongside, and that is deliberate — the quote is a fact about the
   * CALL. A crew that named a price and then watched you pick a destination
   * on the far side of the system would re-quote, and a bill that changes
   * after you accept it is the oldest trick there is. Ask early, pay what
   * you were told.
   *
   * THE TOW IS PRICED ON THE TUG'S WHOLE JOB: out to you, then on to the
   * destination. Same crew-hours rate as the call-out, because it is the
   * same crew and the same hours — see rescueRate for why hours and not
   * kilometres. A surcharge rides on top in lawless space, which is the
   * plan's rule and the existing `crimeScore`: being hauled out of
   * somewhere nobody wants to go costs more, and it should. */
  var TOW_LAWLESS_SURCHARGE = 0.60;   // +60% at the worst crimeScore
  var TOW_MIN_WARP = 25;              // never resolve a tow inside one frame

  function towTime(spec, from, to) {
    var d = V.dist(from, to);
    return 2 * Math.sqrt(Math.max(0, d) / Math.max(1e-6, spec.accel || 0.01));
  }

  function lawlessMult(G, sys) {
    var c = 0;
    if (global.Economy && global.Economy.systemAnalysis && sys) {
      var cs = sys.crimeScore;
      if (cs == null && G.here) cs = G.here.crimeScore;
      c = Math.max(0, Math.min(100, cs || 0)) / 100;
    }
    return 1 + TOW_LAWLESS_SURCHARGE * c;
  }

  /* Every port in the system you could be hauled to, with the quote for
   * each. Returned sorted by price, because the decision the player is
   * making is "what can I afford", not "what is nearest". */
  function towOptions(sys, G, t) {
    if (!G.rescue) return [];
    var spec = findSpec(sys, G.rescue.responder);
    if (!spec) return [];
    var ports = (sys && sys.ports) || [], out = [];
    var mult = lawlessMult(G, sys);
    for (var i = 0; i < ports.length; i++) {
      var st = global.Sim.bodyState(ports[i], sys, t);
      if (!st || !st.pos) continue;
      /* A port that will not have you is not a destination. The refusal
       * already exists and already carries its reason. */
      var barred = dockRefusal ? dockRefusal(G, ports[i]) : null;
      var legOut = G.rescue.distance || 0;
      var legOn = V.dist(G.ship.pos, st.pos);
      var hours = (towTime(spec, { x: 0, y: 0, z: 0 }, { x: legOut, y: 0, z: 0 }) +
                   towTime(spec, G.ship.pos, st.pos)) / 3600;
      var rate = rescueRate(spec, G, legOut);
      var fee = rate.free ? 0
              : Math.round((RESCUE_CALLOUT + RESCUE_PER_HOUR * hours +
                            RESCUE_PER_TONNE * Math.max(0, G.ship.mass || 0)) *
                           mult * (rate.operator === 'syndicate' ? SYNDICATE_MULT : 1) +
                           (rate.holdCut || 0));
      out.push({ port: ports[i].id, name: ports[i].name, dist: legOn,
                 seconds: towTime(spec, G.ship.pos, st.pos), fee: fee,
                 free: rate.free, barred: barred ? barred.text : null });
    }
    out.sort(function (a, b) { return a.fee - b.fee || a.dist - b.dist; });
    return out;
  }

  /* Upgrade the inbound call from a transfer to a tow. Allowed right up to
   * the moment the hose goes across, because a pilot watching a tender
   * close should be able to change their mind about what they need. */
  function requestTow(sys, G, t, portId, hooks) {
    if (!G.rescue) return { ok: false, why: 'nobody is coming — transmit a mayday first' };
    if (global.Sim.towActive(G.ship)) return { ok: false, why: 'you are already under tow' };
    var opts = towOptions(sys, G, t);
    var pick = null;
    for (var i = 0; i < opts.length; i++) if (opts[i].port === portId) pick = opts[i];
    if (!pick) return { ok: false, why: 'no such port in this system' };
    if (pick.barred) return { ok: false, why: pick.barred };

    G.rescue.service = 'tow';
    G.rescue.dest = portId;
    G.rescue.fee = pick.fee;
    G.rescue.towSeconds = pick.seconds;
    var line = (pick.free ? 'No charge' : pick.fee + ' cr') + ' to haul you to ' +
               pick.name + ' — ' + fmtKm(pick.dist) + ', about ' + fmtEta(pick.seconds) +
               ' once they have you on the cable.';
    G.rescue.text = line;
    if (hooks && hooks.say) hooks.say('Tow agreed.  ' + line, 9);
    if (hooks && hooks.sound) hooks.sound('click');
    return { ok: true, fee: pick.fee, port: portId, seconds: pick.seconds, text: line };
  }

  /* Back to a transfer. */
  function cancelTow(G, hooks) {
    if (!G.rescue || G.rescue.service !== 'tow') {
      return { ok: false, why: 'no tow is arranged' };
    }
    G.rescue.service = 'transfer';
    G.rescue.dest = null;
    var spec = null, sys = G.sys;
    if (sys) spec = findSpec(sys, G.rescue.responder);
    if (spec) G.rescue.fee = rescueRate(spec, G, G.rescue.distance || 0).fee;
    if (hooks && hooks.say) hooks.say('Tow cancelled — they will top you off instead.', 6);
    return { ok: true };
  }

  var RESCUE_SCRAMBLE = 90;        // s — crew aboard, drive spooled
  var RESCUE_HOLD = 6;             // s alongside before the tanks are full
  var RESCUE_CLOSE = 3.5;          // km — near enough to pass a hose
  var RESCUE_MATCH = 0.05;         // km/s — and slow enough

  function stranded(G) {
    var s = G.ship;
    return !s.docked && !s.landed && !(s.thrusterFuel > 0.001);
  }

  function findSpec(sys, id) {
    var p = (sys && sys.patrols) || [];
    for (var i = 0; i < p.length; i++) if (p[i].id === id) return p[i];
    return null;
  }

  /* The temporary boat. Nearest docking port; the boat sits on the pad
   * until it scrambles. Its id is stable per system so a reload rebuilds
   * the same one rather than a second. */
  function launchPortBoat(sys, G) {
    var ports = (sys && sys.ports) || [], best = null, bestD = Infinity;
    for (var i = 0; i < ports.length; i++) {
      var st = global.Sim.bodyState(ports[i], sys, G.t);
      var d = V.dist(st.pos, G.ship.pos);
      if (d < bestD) { bestD = d; best = ports[i]; }
    }
    if (!best) return null;
    var cls = (global.Gen && global.Gen.PATROL_CLASSES && global.Gen.PATROL_CLASSES.tender) ||
              { size: 0.095, color: '#ffd36b', accel: 0.0188, label: 'rescue tender' };
    var spec = {
      id: 'rescue-boat|' + best.id, kind: 'tender', faction: best.faction || null,
      name: best.name + ' boat', className: cls.label, color: cls.color,
      size: cls.size, accel: cls.accel, temporary: true, homePort: best.id,
      rail: { type: 'port', port: best.id }
    };
    (sys.patrols = sys.patrols || []).push(spec);
    sys._ships = null;
    return spec;
  }

  function nearestTender(sys, G, t) {
    var patrols = (sys && sys.patrols) || [], best = null, bestD = Infinity;
    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      if (!eligibleResponder(sp, HELP_TENDER) || sp.rescue || sp.temporary) continue;
      var st = global.Sim.patrolState(sp, sys, t);
      if (!st || !st.pos) continue;
      var d = V.dist(st.pos, G.ship.pos);
      if (d < bestD) { best = sp; bestD = d; }
    }
    return best;
  }

  function startRescue(sys, G, t, hooks) {
    function talk(m, secs) { if (hooks && hooks.say) hooks.say(m, secs || 8); }
    if (G.rescue) return { ok: false, why: 'a tender is already on its way' };
    if ((G.tenderKills || 0) > 0) {
      return { ok: false, why: 'no tender will answer this ship — you have killed one' };
    }
    if (!stranded(G)) return { ok: false, why: 'you have reaction mass; fly to a port' };

    var spec = nearestTender(sys, G, t), temp = false;
    if (!spec) { spec = launchPortBoat(sys, G); temp = true; }
    if (!spec) return { ok: false, why: 'nothing in this system can reach you' };

    var st = global.Sim.patrolState(spec, sys, t);
    var d = st ? V.dist(st.pos, G.ship.pos) : 0;
    var transit = 2 * Math.sqrt(Math.max(0, d - global.Sim.RESCUE_HANDOFF) /
                                Math.max(1e-6, spec.accel || 0.01));
    var eta = RESCUE_SCRAMBLE + transit;
    /* QUOTED WHEN THEY ACCEPT THE JOB, charged when they arrive. The price
     * is a fact about the call, not about the moment of payment, so burning
     * cargo on the way does not shrink the Syndicate's cut — they already
     * named it. */
    var rate = rescueRate(spec, G, d);
    G.rescue = { responder: spec.id, temp: temp, t0: t,
                 scrambleUntil: t + RESCUE_SCRAMBLE, handoffAt: t + eta,
                 fee: rate.fee, quote: rate, distance: d };
    attachRescue(spec, G);

    /* On the air, so the comms list shows the same call a manual mayday
     * would, answered. */
    var call = pushCall(G, {
      from: 'player', name: G.ship.shipName || 'this ship', reg: G.ship.reg || null,
      cls: 'own ship', faction: null, kind: 'stranded', mine: true, want: HELP_TENDER,
      pos: V.clone(G.ship.pos), at: t, until: t + eta + MAYDAY_MARGIN,
      answeredBy: spec.id, victim: null, etaAt: t + eta
    });
    var text = spec.name + ' is coming for you — ' + fmtKm(d) + ' out, about ' +
               fmtEta(eta) + '.' + (temp ? '  Launched from ' + sys.byId[spec.homePort].name + '.' : '') +
               '  ' + (rate.free ? 'No charge.' : rate.fee + ' cr (' + rate.note + ').');
    G.rescue.text = text;
    talk('Reaction mass exhausted.  ' + text, 9);
    if (hooks && hooks.sound) hooks.sound('click');
    return { ok: true, responder: spec, eta: eta, text: text, call: call };
  }

  function attachRescue(spec, G) {
    spec.rescue = { t0: G.rescue.t0, scrambleUntil: G.rescue.scrambleUntil,
                    handoffAt: G.rescue.handoffAt, origin: null, originVel: null,
                    target: V.clone(G.ship.pos), targetVel: V.clone(G.ship.vel) };
    spec.respondTo = 'player';
  }

  /* After a load: the timestamps are in G.rescue, the spec is not. */
  function restoreRescue(sys, G) {
    if (!G.rescue) return null;
    var spec = findSpec(sys, G.rescue.responder);
    if (!spec && G.rescue.temp) spec = launchPortBoat(sys, G);
    if (!spec) { G.rescue = null; return null; }
    if (!spec.rescue) attachRescue(spec, G);
    return spec;
  }

  function endRescue(sys, G, spec, why) {
    if (spec) {
      spec.rescue = null; spec.respondTo = null; spec.respondPos = null;
      spec.live = null; spec.mode = null; spec.rescueHold = 0;
      if (spec.temporary && sys && sys.patrols) {
        var i = sys.patrols.indexOf(spec);
        if (i >= 0) sys.patrols.splice(i, 1);
        sys._ships = null;
      }
    }
    var list = G.distress || [];
    for (var j = list.length - 1; j >= 0; j--) if (list[j].mine) list.splice(j, 1);
    G.rescue = null;
    G.lastRescueEnd = why || null;
  }

  function updateRescue(sys, G, t, dtSim, hooks) {
    function talk(m, secs) { if (hooks && hooks.say) hooks.say(m, secs || 6); }
    var s = G.ship;

    if (!G.rescue) {
      /* UNDER TOW IS NOT STRANDED, even though the tanks are still dry. A
       * ship on a cable is already being dealt with, and without this the
       * frame after the cable goes on would call a second boat for the same
       * emergency — forever, since a tow deliberately does not refuel you. */
      if (global.Sim.towActive && global.Sim.towActive(s)) return;
      if (!stranded(G)) { G.rescueRefused = false; return; }
      if ((G.tenderKills || 0) > 0) {
        if (!G.rescueRefused) {
          G.rescueRefused = true;
          talk('Reaction mass exhausted.  No tender will answer this ship — you killed one.', 9);
        }
        return;
      }
      startRescue(sys, G, t, hooks);
      return;
    }

    var spec = findSpec(sys, G.rescue.responder) || restoreRescue(sys, G);
    if (!spec) return;
    if (!spec.rescue) attachRescue(spec, G);

    /* CALLED OFF the moment you are no longer stranded — docked, landed,
     * or somebody else pumped something across. */
    if (!stranded(G)) {
      /* A WASTED CALL-OUT, and only the navy charges for it — in standing,
       * because what you spent was their goodwill. A harbour tug that turns
       * round having billed nothing has lost nothing; a warship that broke
       * off its patrol for a pilot who did not need it remembers. */
      var q = G.rescue.quote;
      var wasted = q && q.operator === 'navy' && spec.faction &&
                   t - G.rescue.t0 > RESCUE_SCRAMBLE;
      talk(spec.name + ' stands down — you are under way.' +
           (wasted ? '  They note the wasted call-out.' : ''), 5);
      if (wasted && global.Missions) {
        global.Missions.bumpStanding(G, spec.faction, RESCUE_WASTE_STANDING);
      }
      endRescue(sys, G, spec, 'recovered');
      return;
    }
    if (spec.dead) {
      /* You shot the boat that came for you. There is no second one. */
      endRescue(sys, G, null, 'killed');
      return;
    }

    /* The leg chases the hull, not the scene. */
    spec.rescue.target = V.clone(s.pos);
    spec.rescue.targetVel = V.clone(s.vel);

    /* HANDOFF: off the rail and into the live steering, exactly where the
     * rail ends and with the velocity it ends at, so nothing jumps. */
    if (!spec.live && t >= G.rescue.handoffAt) {
      var end = global.Sim.patrolState(spec, sys, G.rescue.handoffAt);
      if (end) {
        global.Sim.wakeNpc(spec, end);
        spec.mode = 'rescue';
        spec.rescueHold = 0;
        talk(spec.name + ' is on final — hold your attitude.', 6);
      }
    }

    if (spec.live && spec.mode === 'rescue') {
      var range = V.dist(spec.live.pos, s.pos);
      var rel = V.dist(spec.live.vel, s.vel);
      if (range < RESCUE_CLOSE && rel < RESCUE_MATCH) {
        spec.rescueHold = (spec.rescueHold || 0) + dtSim;
        if (spec.rescueHold >= RESCUE_HOLD) {
          var quote = (G.rescue && G.rescue.quote) || rescueRate(spec, G, G.rescue.distance || 0);
          var owed = Math.max(0, Math.round(G.rescue.fee || 0));
          /* PAY WHAT YOU CAN; THE REST BECOMES A LIEN. The old code waived
           * the shortfall, which made the whole fee optional for anyone
           * willing to arrive broke. The debt outliving the rescue is what
           * makes the bill real without making being poor fatal. */
          var paid = Math.min(owed, Math.max(0, Math.floor(s.credits || 0)));
          s.credits = (s.credits || 0) - paid;
          var short = owed - paid;
          if (short > 0) addLien(G, short, quote.who || spec.name, t);

          var towing = G.rescue.service === 'tow' && G.rescue.dest &&
                       sys.byId[G.rescue.dest];
          var what;
          if (towing) {
            /* ON THE CABLE. The tanks are NOT filled — that is the service
             * you did not buy, and a tow that also refuelled you would make
             * the transfer pointless. You arrive at a port, where fuel is
             * free anyway, which is the whole reason the tow is worth more
             * than the hose. */
            global.Sim.beginTow(s, sys.byId[G.rescue.dest], sys, t,
                                G.rescue.towSeconds || 3600);
            /* Who has you on the cable, for framing (plantInTug). */
            if (s.tow) s.tow.tug = { name: spec.name || 'the tug',
                                     fac: spec.faction || sys.byId[G.rescue.dest].faction || 'civil',
                                     who: (quote && quote.operator) || (spec.outlaw ? 'syndicate' : 'harbour') };
            G.towsTaken = (G.towsTaken || 0) + 1;
            what = 'on the cable for ' + sys.byId[G.rescue.dest].name;
          } else {
            s.thrusterFuel = s.thrusterCap;
            s.fuel = s.fuelCap;
            s.fuelOut = false;
            if (global.Sim.refreshShip) global.Sim.refreshShip(s);
            G.tenderRescues = (G.tenderRescues || 0) + 1;
            what = 'tanks filled, reaction mass and hydrogen';
          }

          var how = quote.free ? 'no charge — ' + quote.note.replace(/^no charge — /, '')
                  : short > 0 ? paid + ' cr paid, ' + short + ' cr against the hull'
                  : paid + ' cr';
          var line = spec.name + ' — ' + what + '  ·  ' + how;
          if (hooks && hooks.ledger) hooks.ledger(line, 'rescue'); else talk(line, 8);
          if (short > 0) {
            talk((quote.who || spec.name) + ' holds a lien on this hull — ' + lienOwed(G) +
                 ' cr.  Every sale gives up a share until it clears, and the yard is shut to you.', 10);
          }
          if (hooks && hooks.sound) hooks.sound('pay');
          endRescue(sys, G, spec, 'refuelled');
        }
      } else {
        spec.rescueHold = 0;
      }
    }
  }

  /* ---- the lien -----------------------------------------------------------
   *
   * What happens when a rescued pilot cannot pay. The first build had the
   * crew waive the remainder, which was kind and which quietly made the
   * whole fee optional: fly out broke, run the tanks dry, get filled for
   * free. A rescue you can farm is not a punishment, and the dead end it
   * was built to close was never the problem — being broke was.
   *
   * So the debt survives the rescue instead. A lien is money owed against
   * the hull, and it follows the hull rather than the pilot:
   *
   *   - **Every sale gives up a cut** until it clears. The harbour is paid
   *     out of the proceeds, which is the rule `Fleet` already runs on for
   *     unpaid berthing (see screens.js: the debt comes out of the sale).
   *     Nothing new is being invented here, it is the same instrument
   *     pointed at a different bill.
   *   - **The yard will not improve or sell encumbered collateral.** No
   *     equipment, no outfitting, no hull trade while it stands — with the
   *     reason said out loud, per doctrine 5.
   *   - **It does not touch cargo trade, fuel or consumables.** That is
   *     deliberate and it is what stops this being a soft game over: the
   *     one activity that clears the debt is always available, and a pilot
   *     in the red can still buy rounds and fly.
   *
   * A PERCENTAGE, NOT A FLAT CUT, and that is measured rather than assumed.
   * A full twenty-tonne hold grosses 704 cr at the tenth percentile and
   * 340,726 cr at the top across forty seeds — median 4,898. Any flat
   * deduction across that spread is either beneath notice or confiscation.
   * At 20% the cut is ~980 cr of a median sale, which clears a 3,000 cr tow
   * in four sales and a 12,000 cr one in thirteen: felt on every sale,
   * fatal to none. */
  var LIEN_CUT = 0.20;

  function lienOwed(G) {
    var l = G && G.ship && G.ship.lien;
    return l && l.cr > 0 ? l.cr : 0;
  }

  /* Debt is added, never replaced. A pilot rescued twice owes both, and the
   * holder is whoever most recently had to eat the shortfall. */
  function addLien(G, cr, who, t) {
    cr = Math.max(0, Math.round(cr || 0));
    if (!cr) return lienOwed(G);
    var s = G.ship;
    if (!s.lien || !(s.lien.cr > 0)) s.lien = { cr: 0, who: who || 'the harbour', at: t || 0 };
    s.lien.cr += cr;
    s.lien.who = who || s.lien.who;
    return s.lien.cr;
  }

  /* The harbour's cut of one sale. Returns what was taken and whether that
   * finished it, so the caller can say both in one ledger line — a silent
   * deduction from a sale is indistinguishable from a pricing bug. */
  function lienTake(G, gross) {
    var owed = lienOwed(G);
    if (!(owed > 0) || !(gross > 0)) return { taken: 0, cleared: false, left: owed };
    var take = Math.min(owed, Math.max(1, Math.round(gross * LIEN_CUT)));
    var s = G.ship;
    s.lien.cr = owed - take;
    var cleared = !(s.lien.cr > 0);
    var who = s.lien.who;
    if (cleared) s.lien = null;
    return { taken: take, cleared: cleared, left: cleared ? 0 : s.lien.cr, who: who };
  }

  /* Paying it off in one go, for a pilot who has come good. Partial payment
   * is allowed because refusing it would make a half-full purse useless. */
  function payLien(G, cr) {
    var owed = lienOwed(G), s = G.ship;
    if (!(owed > 0)) return { ok: false, why: 'nothing is owed against this hull' };
    var pay = Math.min(owed, Math.floor(Math.max(0, cr != null ? cr : s.credits)));
    if (!(pay > 0)) return { ok: false, why: 'you have nothing to pay it with' };
    s.credits -= pay;
    s.lien.cr = owed - pay;
    var cleared = !(s.lien.cr > 0);
    var who = s.lien.who;
    if (cleared) s.lien = null;
    return { ok: true, paid: pay, cleared: cleared, left: cleared ? 0 : s.lien.cr, who: who };
  }

  /* Why the yard said no. A string, not a boolean, because a greyed row
   * that will not say what is wrong is indistinguishable from a bug. */
  function lienRefusal(G) {
    var owed = lienOwed(G);
    if (!(owed > 0)) return null;
    var who = (G.ship.lien && G.ship.lien.who) || 'the harbour';
    return who + ' holds a lien on this hull — ' + owed +
           ' cr outstanding. The yard will not fit or trade her until it clears';
  }

  var ATTACK_STANDOFF = 6;       // km — where an attacker tries to sit
  var AIM_CONE = 0.035;          // rad — generous, ships are tens of metres
  var WITNESS_RANGE = 150000;    // km — "the same patch of space"
  var DISTRESS_DELAY = 10;       // s — how long a victim needs to squawk
  var WANTED_HUNT = 800;         // bounty at which police attack and ports refuse
  /* Killing a warship is not the same offence as killing a patrol cutter,
   * and a liner is full of people who were going somewhere. */
  /* Shooting a rescue tender sits above killing a patrol cutter, and it
   * should: a cutter came looking for you, and the tender was on its way
   * to help somebody. It is the one hull in the game whose only defence
   * is that everyone agrees not to. */
  /* SHOOTING SOMEBODY IN A SUIT (2026-11-13). Astra: "firing on a suited
   * person with transponder on is one of the heaviest crimes." It belongs
   * at the top of the killing ladder for the same reason the tender does,
   * only more so: a rescue tender at least has a hull. A person on a
   * beacon has a visor, and the only thing between them and you is that
   * everybody agreed not to. */
  var BOUNTY = { demand: 400, assault: 300, kill: 2800, killPolice: 6000,
                 killNavy: 12000, killLiner: 9000, killTender: 14000,
                 killSuited: 16000,
                 smuggling: 0, sabotage: 30000,
                 /* FRAMING A TUG (Phase 18, 2026-10-31): planting cargo in
                  * the hold of the boat towing you, and being seen at it.
                  * Narcotics are ugly smuggling with somebody else's name on
                  * it; restricted arms or milfuel is a serious frame, and a
                  * serious frame that is reported also marks you (markPirate). */
                 frame: 1500, frameSerious: 9000,
                 /* A hardpoint hidden in the hold, seen firing by the law
                  * (HOLD INTO A HARDPOINT, 2026-11-20). */
                 armament: 2500 };
  /* THE MORE YOU TAKE, THE WORSE THE CRIME (2026-10-30). Astra, when a
   * transfer at gunpoint came to 41,028 cr: "that's a lot of money, it
   * should be a more serious crime the more money you take." So a hold-up
   * is charged at its flat rate (BOUNTY.demand: having pointed a gun) plus
   * half of what you took - credits, or cargo at its base price. Half, not
   * all: getting caught should cost you most of a big score, not more than
   * all of it, or nobody would ever take the risk and the transfer would be
   * a trap rather than a choice. A cash box of 1,900 cr adds 950 to the
   * bounty - past WANTED_HUNT with the flat charge, so the police come -
   * and a 40,000 cr transfer adds 20,000. The price of a witness's silence
   * rises with it (HUSH_LOOT_SHARE): keeping quiet about a fortune is a
   * bigger thing to keep quiet about. */
  var LOOT_BOUNTY_SHARE = 0.5;
  var HUSH_LOOT_SHARE = 0.15;
  function lootBounty(loot) { return loot > 0 ? Math.round(loot * LOOT_BOUNTY_SHARE) : 0; }
  var SMUGGLING_FINE_PER_TONNE = 180;   // cr/t, on top of losing the cargo itself
  var SEARCH_FLOOR = 0.12;   // even the most permissive system still checks sometimes

  /* Dumping reactor waste in open space. Deliberately far above what a
   * reprocessing plant charges to take it properly (economy.js: roughly
   * 130-190 cr/t): the fine has to beat the fee even after the odds of
   * getting away with it, or dumping stays the rational play and the
   * disposal run — which is the actual content — never gets flown. At the
   * producer's end you are paid 310-620 cr/t to load the stuff, so this
   * also has to exceed THAT to stop "load and dump" being free money. */
  var DUMPING_FINE_PER_TONNE = 520;

  /* ---- how bad is it, exactly --------------------------------------------
   * A flat rate per tonne said every illegal cargo was the same crime, and
   * it plainly is not. The ladder, worst last:
   *
   *   1  narcotics   somebody's vice
   *   2  arms        somebody's war
   *   3  milfuel     naval materiel, in hands the navy did not licence
   *
   * Radioactive waste inside a Syndicate hold is worse than all three and
   * is deliberately NOT on this ladder: it is a flat WASTE_FINE and an
   * expulsion, handled in wasteCustoms, because that is a protection racket
   * enforcing its own law rather than a state enforcing a graded one.
   *
   * The multipliers are chosen against SMUGGLING_FINE_PER_TONNE so that a
   * typical ten-tonne run lands somewhere meaningful: 1,800 cr of narcotics,
   * 4,500 of arms, 9,000 of naval fuel — the last of which sits just under
   * the 10,000 flat fine for waste, which is the ordering we want and it
   * falls out of the numbers rather than being asserted. */
  var CONTRABAND_SEVERITY = { 1: 1, 2: 2.5, 3: 5 };
  var STANDING_HIT = { 1: -8, 2: -14, 3: -22 };

  /* Standing at which the navy considers you fit to be carrying its fuel.
   * The same gate the Chernobyl drive itself is sold behind, deliberately:
   * one number, so a pilot cleared to own the drive is cleared to carry
   * what it burns, and nobody has to discover a second threshold. */
  var MILFUEL_LICENCE_STANDING = 40;

  function fineFor(tonnes, sev) {
    return tonnes * SMUGGLING_FINE_PER_TONNE * (CONTRABAND_SEVERITY[sev] || 1);
  }

  /* WHAT COUNTS AS CONTRABAND DEPENDS ON WHO IS ASKING, and military drive
   * fuel is the case that forces the distinction. Narcotics and arms are
   * illegal in anyone's hold. Milfuel is a legal, openly traded commodity —
   * bred at licensed plants, sold at a listed price — and it is an offence
   * only when the ship carrying it has no standing with the flag that
   * stopped it. Flagging it `contraband` in the catalogue would have made
   * the entire legitimate trade a crime, which is not the same rule at all.
   *
   * Returns 0 for "not an offence here", or the severity tier. */
  function contrabandSeverity(G, cid, fac) {
    var com = (global.Economy && global.Economy.BY_ID) ? global.Economy.BY_ID[cid] : null;
    if (!com) return 0;
    if (com.contraband) return com.severity || 1;
    if (com.milfuel) {
      var st = global.Missions ? global.Missions.standing(G, fac) : 0;
      return st >= MILFUEL_LICENCE_STANDING ? 0 : (com.severity || 3);
    }
    return 0;
  }
  var REPORT_FLOOR = 0.15;   // even a lawless system has someone who talks

  /* ---- the player's fittings -------------------------------------------- */

  function initShip(ship) {
    if (ship.hullId === undefined) ship.hullId = 'talon';
    if (ship.hullMax === undefined) ship.hullMax = HULLS[ship.hullId].hullMax;
    if (ship.hullHp === undefined) ship.hullHp = ship.hullMax;
    if (ship.gun === undefined) ship.gun = 'pulse';   // you start armed, barely
    if (ship.turret === undefined) ship.turret = null;
    if (ship.shield === undefined) ship.shield = null;
    if (ship.shieldHp === undefined) ship.shieldHp = 0;
    if (ship.heatshield === undefined) ship.heatshield = null;
    if (ship.heatShed === undefined) ship.heatShed = 0;
    if (ship.heat === undefined) ship.heat = 0;
    if (ship.missiles === undefined) ship.missiles = 0;
    if (ship.sinks === undefined) ship.sinks = 0;
    if (ship.decoys === undefined) ship.decoys = 0;
    /* Slots last: migrateFit reads the four legacy fields above and turns
     * them into a fit, then syncLegacy writes them back in the new
     * spelling. A ship that has never seen this code comes out of it with
     * a Class 1 pulse in hardpoint0, which is what "you start armed,
     * barely" now means. */
    migrateFit(ship);
    return ship;
  }

  function npcHull(spec) {
    if (spec.hullHp === undefined) {
      spec.hullMax = NPC_HULL[npcClass(spec)] || 50;
      spec.hullHp = spec.hullMax;
    }
    return spec.hullHp;
  }

  /* ---- and what it takes to get THROUGH to the hull ----------------------
   * NPCs have never had shields. Everything shot at one went straight into
   * hullHp, which had a consequence nobody had noticed: `vsShield` and
   * `vsHull` have been on every gun in the catalogue since the particle
   * retier and NOTHING HAS EVER READ THEM. There was exactly one shield in
   * the game, it belonged to the player, and the player's own guns never hit
   * it — so the pulse-soaks / beam-drains interaction that the whole weapon
   * design rests on has been inert the entire time. This is the change that
   * switches it on, which matters more than the animation that asked for it.
   *
   * WHO CARRIES ONE is a statement about the ship, in the same voice as
   * NPC_HULL above. Warships and money have them; working hulls mostly do
   * not, because a generator is 4,800 credits, two megawatts and four tonnes
   * and a freighter would rather have the tonnage.
   *
   * The rescue tender is the interesting entry: unarmed, and shielded. It
   * flies INTO fights to pull people out, so what keeps it alive is being
   * hard to kill by accident rather than being able to shoot back — which is
   * the same argument BOUNTY.killTender already makes from the other end.
   *
   * A pirate's is deliberately feeble. It is grey-market kit on a hull that
   * is one bad week from being scrap, and twenty points is the difference
   * between a fight and a formality without being a wall.
   *
   * Lazy, exactly like npcHull, so the generator still never has to know
   * combat exists. */
  /* SIZE IS A REAL PROPERTY, and it lives in the model library rather than
   * here. Every imported hull comes in three variants — `shuttle-s`,
   * `shuttle-m`, `shuttle-l` and so on for all thirteen families — and
   * `Render.HULL_ASSIGN` says which one a class actually flies. So an entry
   * below may be one number for every size, or a per-size object when the
   * variant is the whole point:
   *
   *   - A SHUTTLE only has the volume for a generator in its largest form.
   *     Four tonnes and two megawatts is a lot to find on a hull whose job
   *     is being the one nobody scans twice.
   *   - AN ESCAPE POD never does, at any size. There is nothing aboard one
   *     but people and an hour of air, and a pod that could be shielded
   *     would be a pod somebody argued about shooting.
   *
   * Read through HULL_ASSIGN rather than off a number, because the
   * assignment is editable at runtime — `Render.assignHull('pirate',
   * 'fighter-s')` is offered as a design surface — and a shuttle that has
   * been reassigned to the large model should get the large model's answer.
   * Reached through `global` at call time, not bound at load: render.js
   * loads AFTER this file, and npcShield only ever runs once something has
   * been shot at, which is long after boot. */
  var NPC_SHIELD = {
    escape_pod: { s: 0, m: 0, l: 0 },   // never, at any size
    shuttle: { s: 0, m: 0, l: 15 },     // only the big one has the room
    freighter: 0, tanker: 0, hauler: 0,
    pirate: 20,          // bought off the same counter as its lasers
    police: 30,
    tender: 25,          // unarmed, and built to survive somebody else's fight
    merc: 40,            // this is what you are paying for
    liner: 45,           // insured, and full of people
    navy: 90,            // you do not crack one of these with a photon
    /* PROVISIONAL (2026-12-16): the Navy's generator, until a capital's is
     * measured against what a player can actually bring to bear. What it
     * is not is the zero it was by accident - see npcClass. */
    capital: 90
  };

  /* 's' | 'm' | 'l', off the model this class is currently assigned. Falls
   * back to 'm' rather than to nothing, so a class with no model — or a run
   * with render.js absent, which the headless suites are — still gets the
   * middle answer instead of an undefined one. */
  function hullSize(cls) {
    var R = global.Render;
    var id = R && R.HULL_ASSIGN && R.HULL_ASSIGN[cls];
    var m = /-(s|m|l)$/.exec(id || '');
    return m ? m[1] : 'm';
  }

  /* Can this ship pick a canister up at all? Read off the fit rather than
   * off a flag, the same way `fittedEquipment` reads the ship rather than a
   * table, so selling the scoop takes the capability with it and no second
   * piece of state can drift out of agreement with the slot. */
  function hasScoop(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      if (list[i].item.kind === 'scoop') return true;
    }
    return false;
  }
  function hasSkimmer(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      if (list[i].item.kind === 'skimmer') return true;
    }
    return false;
  }

  /* ---- what your scanner can tell you ------------------------------------
   * 0 nothing, 1 a fraction, 2 the numbers. Reads off the slots like
   * everything else, so fitting one is the only step. */
  function scanLevel(ship) {
    var list = fittedList(ship), best = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'scanner' && (it.scan || 0) > best) best = it.scan;
    }
    return best;
  }

  /* A magnetometer FITTED: 0 or 1. 0 is still the hull's own (fieldlines.js). */
  function magLevel(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'magnet') return 1;
    return 0;
  }

  /* The survey grade fitted: 0 none, 1 scanner, 2 gamma spectrometer, 3
   * deep array (survey.js CLASS says what each reads). */
  function surveyLevel(ship) {
    var list = fittedList(ship), best = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'survey' && (it.survey || 0) > best) best = it.survey;
    }
    return best;
  }

  /* COMPENSATED FOR THE SHIP IT IS BOLTED TO (Astra, 2026-11-12).
   *
   * I had the shielded array's `quiet` as "a housing that does not
   * answer a coil", which is a wrong idea about the wrong thing: nothing
   * is pinging you. Astra put it right in two sentences - everything
   * that runs draws current and current makes a field, so there IS a
   * signature, it just should not be much; and this is "the only survey
   * meter that takes the ship's own magnetic fields into account".
   *
   * That second one is the whole instrument, and it is real
   * magnetometry: an aeromagnetic survey has to model and subtract the
   * aircraft's own field before the ground underneath means anything.
   * Every other array in the catalogue reads the world through the
   * reactor it is sitting next to. This one knows its own noise.
   *
   * And knowing its own noise is why it does both of the things it does:
   *
   *   - IT CAN BE RUN DARK. A survey array with the radiators shut is a
   *     powered instrument you cannot account for. One that already
   *     models its own emission can be run inside the shroud suite's
   *     silence without breaking it - which means the Guild's reward
   *     needs the OTHER chain's reward before it means anything, and
   *     the Guild bars neither.
   *   - IT READS A THIRD MORE GROUND PER PASS (Survey.swathAt). Not a
   *     bigger aperture: the same aperture, keeping cells the others
   *     throw away as contaminated.
   *
   * One property, two numbers, and neither of them is stealth of its
   * own. */
  /* The best weather sounder fitted, 0 for none (met data slice 2). */
  function sounderLevel(ship) {
    if (!ship) return 0;
    var list = fittedList(ship), best = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'sounder' && (it.sounder || 0) > best) best = it.sounder;
    }
    return best;
  }
  /* The best gravimeter fitted, 0 for none.
   *
   * READ FROM THE SLOTS (2026-11-22). This read `ship.fittings`, a field
   * nothing in the game sets - the fit lives in the slot map (fitMap /
   * fittedList), as every other instrument's level reads it. So a
   * gravimeter bought and fitted read nothing at all, and the GRAVITY
   * page said "NO GRAVIMETER FITTED" over one that was. The tests built
   * a ship with a `fittings` list by hand, and so passed. Found writing
   * the sounder's level next to it. */
  function gravLevel(ship) {
    if (!ship) return 0;
    var list = fittedList(ship), best = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'gravity' && (it.gravity || 0) > best) best = it.gravity;
    }
    return best;
  }

  function surveyQuiet(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      if (list[i].item.kind === 'survey' && list[i].item.quiet) return true;
    }
    return false;
  }

  /* A reading on one ship, or null if you have nothing fitted to read it
   * with. Deliberately returns null rather than zeroes: "no scanner" and
   * "an undamaged ship" must not look the same on the instrument.
   *
   * Asking settles the lazy hull and shield assignments early. That is safe
   * precisely because both are pure functions of the spec's class — looking
   * at a ship cannot change what it turns out to be made of, it only
   * decides it sooner, which is the same trick npcHull has always played on
   * the first shot. */
  function scanShip(ship, spec, sys) {
    var level = scanLevel(ship);
    if (!level || !spec) return null;
    npcHull(spec);
    npcShield(spec);
    var max = spec.hullMax || 1;
    var out = {
      level: level,
      hullFrac: Math.max(0, Math.min(1, (spec.hullHp || 0) / max))
    };
    if (spec.shieldMax > 0) {
      out.shieldFrac = Math.max(0, Math.min(1, (spec.shieldHp || 0) / spec.shieldMax));
    }
    if (level >= 2) {
      out.hullHp = spec.hullHp;
      out.hullMax = spec.hullMax;
      out.shieldHp = spec.shieldHp || 0;
      out.shieldMax = spec.shieldMax || 0;
    }
    if (level >= 3) out.arms = npcArmament(spec, sys, ship);
    return out;
  }

  /* What the other ship would point at you, read off the SAME tables the
   * NPC gunnery loop fires from (npcFire: TRADER_GUN for anything civil,
   * SYNDICATE_GUN for the mob's own police, NPC_GUN for the rest) and the
   * same rack roll a pirate's crate cooks off from (pirateRack). One set
   * of numbers with two readers, so the analyser cannot describe a gun
   * the ship does not then fire. Passing `sys` settles the rack the way
   * the first shot would; without it, an unsettled rack reads as unknown
   * rather than as absent. */
  function hasTradeAnalyser(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'analyser') return true;
    return false;
  }

  /* The 1,000 cr trade analyser (kind 'portanalyser'), which is NOT what
   * hasTradeAnalyser asks about — see the EQUIPMENT entry for the names. */
  function hasPortAnalyser(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'portanalyser') return true;
    return false;
  }

  /* What YOUR fitted guns do per second, for the comparison. Damage over
   * cooldown, summed over every gun in the fit — the same two numbers the
   * NPC's line is built from, so the ratio compares like with like. */
  function playerDps(ship) {
    var list = fittedList(ship), dps = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'gun' && it.dmg > 0 && it.cooldown > 0) dps += it.dmg / it.cooldown;
    }
    return dps;
  }

  /* THE SAME SUM WITH THE MINING LASERS LEFT OUT (2026-12-28, Follow me
   * stage 2). A ship on your wing joins your fight when her weapons match
   * the attacker's, and a mining laser is a tool: she does not fire one at
   * a ship, so it cannot count for her. playerDps above is NOT changed and
   * still counts them: your own target panel is not this stage's to
   * change, and you can and do turn a mining laser on a ship. */
  function weaponDps(ship) {
    var list = fittedList(ship), dps = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it.kind === 'gun' && !it.mining && it.dmg > 0 && it.cooldown > 0) dps += it.dmg / it.cooldown;
    }
    return dps;
  }

  /* THE TWO LINES OF THE COMPARISON, theirs over yours. They were written
   * out twice in the target panel (main.js, the analyser's arms row) as a
   * bare 1.25 and 0.8. Since 2026-12-28 a follower decides whether to
   * fight on the first of them (wingfight.js outGunned), so the panel and
   * the rule read one pair: the panel cannot say "even" of a ship the rule
   * calls out-gunned.
   *
   * WHAT THE FIGURE CAN SAY OF A FOLLOWER (measured 2026-12-28 with
   * `node tools/measure-wingfight.js arms`: each of the 18 guns in
   * EQUIPMENT, one fitted, against each of five attackers). The panel's
   * figure for an attacker is 0.9/s (armed trader), 4.5/s (pirate, and
   * lawful police) or 14.4/s (navy and the Syndicate's enforcers: the
   * mass driver, the highest there is). Of the 18 guns 16 are weapons;
   * the weakest is the photon pulse laser at 12.5/s and the strongest the
   * kaon beam at 66.7/s. The worst ratio an armed follower can meet is
   * therefore 14.4 / 12.5 = 1.16, which is "even": NO ATTACKER OUT-GUNS A
   * FOLLOWER WHO HAS ONE WEAPON FITTED, of any kind (0 of 80 cells). Only
   * a ship with no weapon at all (an empty fit, or mining lasers alone)
   * is out-gunned, and she is out-gunned by every armed ship. Guns only:
   * racks are stage 3 and may move this.
   *
   * THE PANEL UNDERSTATES LAWFUL POLICE. It reads NPC_GUN (4.5/s) for a
   * police cutter; updateNpcFire fires POLICE_GUN (10.0/s). The table was
   * printed under both readings. One cell of the 80 changes band: a
   * single pulse laser against a police cutter is "edge" by the panel's
   * figure (0.36) and "even" by the gun really fired (0.80, on the line).
   * Neither reading is out-gunned, in that cell or any other, so the
   * follower's yes or no is the same under both today; what differs is
   * the word. The follower's rule uses the panel's figure, as the design
   * asks (section 8). The difference is put to the owner; it is not
   * settled here. */
  var ARMS_OUTGUN = 1.25, ARMS_EDGE = 0.8;
  function armsBand(vs) {
    if (vs === undefined || vs === null || vs !== vs) return null;
    return vs > ARMS_OUTGUN ? 'out-guns' : vs < ARMS_EDGE ? 'edge' : 'even';
  }

  /* A FOLLOWER SHOWS HER OWN GUNS (2026-12-28, Follow me stage 2). The
   * rows below would call her a freighter (kind 'fleet' is civil) and
   * print the trader's defensive gun, whatever she carries. Scanned, she
   * reports her fit instead: her weapons' damage a second (weaponDps, so
   * no mining laser), the gun by name or how many, and the longest reach
   * among them. No rack: racks are stage 3. Her record is found through
   * WingFight, and the game through global.Game as crew.js reaches it;
   * without that module, or with no record behind her, this answers null
   * and she falls through to the rows below as she did before. */
  function followerArmament(spec, ship) {
    var WF = global.WingFight;
    var rec = WF && WF.recOf ? WF.recOf(global.Game, spec) : null;
    if (!rec) return null;
    var guns = WF.weapons(rec);
    if (!guns.length) return { armed: false, text: 'unarmed' };
    var range = 0;
    for (var i = 0; i < guns.length; i++) range = Math.max(range, guns[i].item.range || 0);
    var name = guns.length === 1 ? guns[0].item.name : guns.length + ' guns';
    var dps = weaponDps(rec);
    var mine = ship ? playerDps(ship) : undefined;
    return {
      armed: true, gun: name, range: range, dps: dps, rack: null,
      vsYou: mine === undefined ? undefined : (mine > 0 ? dps / mine : Infinity),
      text: name + '  ' + dps.toFixed(1) + '/s to ' + range + ' km'
    };
  }

  function npcArmament(spec, sys, ship) {
    if (spec && spec.follower) {
      var hers = followerArmament(spec, ship);
      if (hers) return hers;
    }
    if (!isArmedNpc(spec)) return { armed: false, text: 'unarmed' };
    /* A runner reads as a freighter until she shows her gun. */
    var civil = !(spec.raider || spec.firedOnYouAt !== undefined) &&
                (spec.kind === 'trader' || spec.kind === 'trade' || spec.kind === 'fleet' ||
                 spec.defending || !spec.kind);
    var elite = spec.kind === 'police' && spec.faction === 'outlaw';
    var gun = civil ? TRADER_GUN : carriesDriver(spec) ? NPC_DRIVER : elite ? SYNDICATE_GUN : NPC_GUN;
    var name = civil ? 'defensive gun' : gun === NPC_DRIVER ? 'mass driver' : elite ? 'muon beam' : 'patrol laser';
    var rack;
    if (sys) rack = !!pirateRack(sys, spec);
    else rack = spec.rack === undefined ? null : !!spec.rack;
    var dps = gun.dmg / gun.cooldown;
    var mine = ship ? playerDps(ship) : undefined;
    return {
      armed: true, gun: name, dmg: gun.dmg, range: gun.range,
      cooldown: gun.cooldown, dps: dps, rack: rack,
      /* Theirs over yours. Undefined without a ship to compare against;
       * Infinity when you carry nothing, which is the honest answer. */
      vsYou: mine === undefined ? undefined : (mine > 0 ? dps / mine : Infinity),
      text: name + '  ' + dps.toFixed(1) + '/s to ' + gun.range + ' km' +
            (rack ? '  ·  bootleg rack' : rack === null ? '' : '')
    };
  }

  function npcShield(spec) {
    if (spec.shieldMax === undefined) {
      var cap = NPC_SHIELD[npcClass(spec)];
      if (cap === undefined) cap = 0;                 // unknown hulls fly bare
      else if (typeof cap === 'object') cap = cap[hullSize(npcClass(spec))] || 0;
      spec.shieldMax = cap;
      spec.shieldHp = cap;
    }
    return spec.shieldHp;
  }

  /* ---- heat, on both sides of the gun ------------------------------------
   * Heat was the player's alone, and it should never have been. The whole
   * thermal model — a rising load, a shed rate, damage past a limit, sinks
   * that buy you a few seconds — was sitting in `sim.js` behind a function
   * that never once mentions the player: `updateHeating(ship, sys, t, dt)`
   * asks for `heat`, `heatShed`, `pos`, `vel` and `hullHp` and does not
   * care whose they are. Nothing was stopping an NPC from having them
   * except that nobody had handed them over.
   *
   * That gap was blocking two features at once — bootleg ordnance cooking
   * off in a pirate's rack, and any weapon whose damage is thermal — and
   * both were blocked on the same missing field. So this is the same move
   * the shield already made: ONE RULE WITH TWO OWNERS, rather than two
   * models to keep in step.
   *
   * LAZY, exactly like `npcShield`, and for the same reason. `heatShed` is
   * undefined until something actually heats this ship, and the tick skips
   * anything that has never been heated — so a sky full of ships nobody
   * has fired on costs one `undefined` test each, and a fight costs the
   * arithmetic for the handful of hulls in it.
   *
   * WHAT DOES NOT COME FREE, and is worth being honest about: because the
   * field only appears when something heats the ship, an NPC that dives
   * into an atmosphere without having fired does not burn up. That is very
   * nearly never — traffic is on rails between ports and does not go
   * aerobraking — and paying for every hull in the system every frame to
   * cover it would be the wrong trade. */
  /* How much of a shot stays behind as heat, by delivery. Calibrated
   * against the shed rates below: a photon beam on a pirate (14/s shed)
   * nets about +13/s, which walks a cold hull up to the cook-off band in
   * roughly six seconds of held fire. Enough to be a tactic, nowhere near
   * enough to replace shooting the thing. */
  var THERMAL_SHARE = { pulse: 0.35, intermittent: 0.50, beam: 1.00, kinetic: 0.10 };   // a slug is a blow, not a burn
  var THERMAL_DEFAULT = 0.35;
  var THERMAL_GAIN = 1.6;

  /* WHAT THIS NUMBER IS, because getting it wrong is easy and silent:
   * `sim.js` sheds `BASE_HEAT_SHED + ship.heatShed`, so this is the hull's
   * cooling ABOVE THE BARE 18/s that everything radiates for free — the
   * same slot the player's heat shield fills. A pirate at 0 is not a ship
   * with no cooling, it is a ship with nothing but its own skin. */
  var NPC_SHED = {
    escape_pod: 0,
    shuttle: 2,
    /* Bulk hulls are mostly surface, and carry almost nothing that makes
     * heat. A freighter is never the ship that cooks. */
    freighter: 10, tanker: 10, hauler: 8,
    /* Nothing. Nobody paid for radiators on a hull bought to be expendable,
     * which is the same reason its guns came off the grey counter — and it
     * is what makes a pirate the ship most likely to cook its own rack. */
    pirate: 0,
    police: 6,
    merc: 9,
    tender: 8,
    liner: 14,
    /* Built around the problem. You do not overheat one of these. */
    navy: 30
  };

  function npcHeat(spec) {
    if (spec.heatShed === undefined) {
      spec.heat = 0;
      spec.heatShed = NPC_SHED[npcClass(spec)];
      if (spec.heatShed === undefined) spec.heatShed = 18;   // bare hull, as sim.js
    }
    return spec.heat;
  }

  /* Add heat to somebody else's ship. `by` records who did it, because a
   * hull that cooks itself firing its own guns is an accident and a hull
   * the player cooked is a kill — and the difference is a bounty. */
  function addNpcHeat(spec, units, by) {
    npcHeat(spec);
    spec.heat += units;
    if (by) spec.heatBy = by;
  }

  /* ---- a pirate's rack, and what heat does to it -------------------------
   * "NPCs fly it too." They could not, before, for a reason that turned out
   * to be structural rather than lazy: NPCs never launch missiles, so there
   * is no launch for a seeker to hang on. The player's version of this
   * mechanic hangs on the rail; theirs cannot.
   *
   * So it triggers on the thing that was always the real driver anyway.
   * Unstable propellant is unstable WHEN HOT — that is the whole design
   * note — and a hull carrying grey-market ordnance that gets hot enough
   * does not need a launch to set it off. Which means the player can now
   * DO something about a pirate other than shoot it: heat it up and let
   * its own cheap crate finish the job. That is a tactic that did not
   * exist ten minutes ago and it exists because heat stopped being
   * player-only.
   *
   * SEEDED, like every other fact about a pirate's fit-out. Whether this
   * one is carrying and how bad the crate is are hashed off the ship's own
   * id salted with the system seed — the same discipline `manifestFor`
   * already uses for its hold — so the same pirate in the same system is
   * always the same gamble, and reloading does not shop for a better one.
   * The IGNITION is a live roll; the CARGO is not. */
  var RACK_HEAT = 78;            // where a cheap crate starts to be a problem
  var RACK_IGNITE_PER_S = 0.22;  // at HEAT_MAX, worst crate — scaled down from there
  var RACK_DAMAGE = 46;

  function pirateRack(sys, spec) {
    if (spec.rack === undefined) {
      /* Only the hulls that would actually be buying grey. A navy cutter
       * does not run bootleg ordnance and a liner does not run any. */
      var cheap = spec.kind === 'pirate' || spec.cls === 'pirate';
      if (!cheap) { spec.rack = null; return null; }
      var h = RNG.hashString('rack|' + ((sys && sys.seed) || '?') + '|' +
                             (spec.id || spec.name || '?'));
      /* Two draws out of one hash, shifted rather than re-hashed: does it
         carry, and how bad is what it carries. */
      spec.rack = ((h % 100) < 55)
        ? { batch: (((h >>> 8) % 1000) / 1000) }
        : null;
    }
    return spec.rack;
  }

  /* One proxy object, reused. `updateHeating` wants a single thing carrying
   * position, velocity, heat and hull; an NPC keeps its position on `live`
   * (which is rebuilt every time it is lifted off its rail) and its heat and
   * hull on the SPEC (which is not). Copy in, run the shared rule, copy
   * back — six lines, and no second thermal model to keep in step.
   *
   * Heat lives on the spec deliberately: a ship that goes to sleep and
   * wakes up a few seconds later should still be hot, the same way it is
   * still damaged. */
  var HEAT_PROXY = { pos: null, vel: null, heat: 0, heatShed: 0, hullHp: 0 };

  /* WHOSE HEAT, WHEN IT WAS NOT YOURS (2026-12-28, Follow me stage 2).
   * damageNpcBy books a hit's heat to the id of the ship that fired, and
   * until now a hull cooked by anybody but you was marked dead with no
   * kill booked to anyone. A ship on your wing with a thermal gun would
   * so have killed for nothing: no line in your journal, no charge for a
   * cutter, no credit for a pirate. If the id is a live follower's, the
   * death is her kill (killNpc with her as `by`), which is yours. Null
   * for every other id, and in a build without wingfight.js. */
  function cookedByWing(sys, sp) {
    var WF = global.WingFight;
    return WF && WF.followerById && sp.heatBy && sp.heatBy !== 'player' ? WF.followerById(sys, sp.heatBy) : null;
  }

  function updateNpcHeat(sys, G, t, dtSim, hooks) {
    if (!(dtSim > 0)) return;
    var Sim = global.Sim;
    if (!Sim || !Sim.updateHeating) return;
    var pats = sys.patrols || [];
    for (var i = pats.length - 1; i >= 0; i--) {
      var sp = pats[i];
      if (sp.dead || !sp.live) continue;
      if (sp.heatShed === undefined) continue;      // never been heated
      var px = HEAT_PROXY;
      px.pos = sp.live.pos; px.vel = sp.live.vel;
      px.heat = sp.heat; px.heatShed = sp.heatShed;
      px.hullHp = sp.hullHp === undefined ? Infinity : sp.hullHp;
      var dmg = Sim.updateHeating(px, sys, t, dtSim);
      sp.heat = px.heat;
      /* The renderer already knows how to draw a glowing hull; handing the
       * value over means an overheating pirate LOOKS overheating, which is
       * the only warning anyone else gets. */
      sp.reentryGlow = px.reentryGlow;
      /* A cheap crate in a hot hold. Rolled per second rather than per
         frame, so the odds mean the same thing at any frame rate. */
      var rk = sp.heat >= RACK_HEAT ? pirateRack(sys, sp) : null;
      if (rk) {
        var over = (sp.heat - RACK_HEAT) / Math.max(1, 300 - RACK_HEAT);
        var pIgnite = RACK_IGNITE_PER_S * over * batchFactor({ missileBatch: rk.batch });
        if (Math.random() < pIgnite * dtSim) {
          sp.rack = null;
          if (sp.hullHp !== undefined) {
            sp.hullHp = Math.max(0, sp.hullHp - RACK_DAMAGE);
          }
          (G.explosions = G.explosions || []).push({
            pos: V.clone(sp.live.pos), born: t, small: true, size: 0.4,
            /* `at` on the wall clock like every other blast: without it the
             * renderer's age was NaN and the cook-off was never drawn. */
            at: (typeof performance !== 'undefined' ? performance.now() : 0),
            vel: V.clone(sp.live.vel || V.zero()), t: t
          });
          if (hooks && hooks.say) {
            hooks.say((sp.name || 'A pirate') + "'s rack cooked off.", 5);
          }
          if (hooks && hooks.sound) hooks.sound('warn');
          if (sp.hullHp !== undefined && sp.hullHp <= 0) {
            /* Same attribution question as below: you heated it, you did
               it. Cooking a pirate's own ordnance off is a kill. And a
               ship on your wing who heated it did it for you (see
               cookedByWing). */
            var rackWing = cookedByWing(sys, sp);
            if (sp.heatBy === 'player') killNpc(sys, G, sp, t, hooks);
            else if (rackWing) killNpc(sys, G, sp, t, hooks, rackWing);
            else sp.dead = true;
            sys._ships = null;
            continue;
          }
        }
      }

      if (dmg > 0 && sp.hullHp !== undefined) {
        sp.hullHp = px.hullHp;
        if (sp.hullHp <= 0) {
          /* Cooked. Whose kill it is depends on who put the heat in — the
           * player, if they did it with a thermal weapon; nobody, if the
           * ship simply held its own trigger too long. `killNpc` files the
           * charge, so this is the line that decides whether burning a
           * hull down is murder or an industrial accident. */
          var cookWing = cookedByWing(sys, sp);
          if (sp.heatBy === 'player') {
            killNpc(sys, G, sp, t, hooks);
          } else if (cookWing) {
            killNpc(sys, G, sp, t, hooks, cookWing);
          } else {
            sp.dead = true;
            if (hooks && hooks.say && sp.name) {
              hooks.say(sp.name + ' cooked itself off.', 5);
            }
          }
          sys._ships = null;
        }
      }
    }
  }

  /* ---- one rule for both sides of a fight --------------------------------
   * The shield is a BUCKET, and the delivery multipliers say how much of a
   * shot the bucket is any good against. What was never written down is what
   * happens to a shot that BREAKS THROUGH one, and getting that wrong would
   * quietly undo the design:
   *
   *   - the shot arrives carrying `dmg`
   *   - against the shield it delivers `dmg * vsShield`
   *   - whatever fraction of THAT the shield actually absorbs is the
   *     fraction of the shot that was spent
   *   - the rest of the shot goes on to the hull, at `vsHull`
   *
   * So a pulse wastes 40% of its punch on a full bucket and then opens the
   * plating at x1.2 once the bucket is empty; a beam strips the bucket at
   * x1.5 and is a poor tin-opener afterwards.
   *
   * MEASURED, against a naval cutter — 90 shield over 260 hull — with a flat
   * 20-point shot, so only the delivery differs:
   *
   *     beam alone            22 shots
   *     pulse alone           19
   *     intermittent alone    18
   *     BEAM, THEN PULSE      14      <- strip with one group, open with the other
   *
   * Twenty-two per cent better than the best single weapon, and it is the
   * first time in this project that carrying two kinds of gun has been worth
   * anything at all. Fire groups were built for exactly this and have had
   * nothing to reward until now.
   *
   * Returns what to subtract from each, so the two callers cannot drift. */
  var FLAT_DELIVERY = { vsShield: 1, vsHull: 1 };

  function splitDamage(shieldHp, dmg, delivery) {
    var d = delivery || FLAT_DELIVERY;
    var vs = d.vsShield === undefined ? 1 : d.vsShield;
    var vh = d.vsHull === undefined ? 1 : d.vsHull;
    /* A ZERO-DAMAGE SHOT, which is a real thing: damageAtRange takes a pion
     * to nearly nothing at the edge of its envelope. Without this line the
     * `soaked / offered` below is 0/0, and a NaN written into shieldHp is a
     * ship that can never be hurt again and a shield bar that reads blank
     * forever. Caught by reading rather than by playing, which is the only
     * way it would ever have been caught — nobody notices the shot that did
     * nothing until every shot after it does nothing too. */
    if (!(dmg > 0)) return { shield: 0, hull: 0, through: false };
    if (!(shieldHp > 0) || !(vs > 0)) {
      return { shield: 0, hull: dmg * vh, through: true };
    }
    /* FULLY ABSORBED BY SHIELDS (the mining laser cannon): a shield that is
     * up takes the shot and NOTHING goes through to the hull, even when this
     * shot is the one that empties it. */
    if (d.shieldAbsorbs) {
      return { shield: Math.min(shieldHp, dmg * vs), hull: 0, through: false };
    }
    /* SPLIT (the mass driver, 2026-11-02). Astra: "50% of the slug's damage
     * to the hull and 50% to the shield ... residual static charge on the
     * projectile after electromagnetic acceleration." The charge is the
     * share a shield can catch; the slug is the share it cannot, and goes
     * through whatever the shield's state. Charge the shield could not hold
     * (it ran out) goes on into the plating with the slug. */
    if (d.split > 0) {
      var toShield = dmg * d.split * vs;
      var held = Math.min(shieldHp, toShield);
      var hullPart = dmg * (1 - d.split) * vh + (toShield - held) / vs * vh;
      return { shield: held, hull: hullPart, through: hullPart > 1e-9 };
    }
    var offered = dmg * vs;
    var soaked = Math.min(shieldHp, offered);
    var spent = soaked / offered;                 // share of the shot used up
    var left = dmg * (1 - spent);
    return { shield: soaked, hull: left * vh, through: left > 1e-9 };
  }

  /* ---- lifting a trader off its rail ------------------------------------
   * Traffic ships are pure functions of t and normally never simulated.
   * The moment one is attacked or extorted it needs to be able to flee,
   * fight back or die, so it is promoted into the same patrol-spec shape
   * the encounter system already steers. The route is suppressed while its
   * ship flies free, and marked dead forever if the ship dies — a timetable
   * with no ship on it.
   *
   * If it escapes (drops off the encounter list unhurt), the pseudo-spec is
   * reaped and the timetable resumes. Strictly that teleports it back onto
   * schedule — thousands of kilometres away, where nobody can see it. */
  function liftTrader(sys, state, t) {
    if (!state || !state.route || state.route.dead) return null;
    /* A patrol, a pirate or an escort is a spec already, and her `route` is
     * only her name and id: lifting one made a second ship of her with no
     * class, off a hull that was still flying (2026-12-26). */
    if (state.spec) return state.spec.dead ? null : state.spec;
    // Already lifted?
    var patrols = sys.patrols || (sys.patrols = []);
    for (var i = 0; i < patrols.length; i++) {
      if (patrols[i].liftedFrom === state.route) return patrols[i];
    }
    var route = state.route;
    route.suppressed = true;
    /* A trader's flag is its home port's flag: robbing the run from Halden
     * Dock is a crime Halden Dock's faction remembers, and their ports are
     * the ones that close to you. 'civil' is the fallback for a ship that
     * genuinely belongs to nobody, and nobody avenges it. */
    var faction = route.faction ||
                  (state.from && state.from.faction) ||
                  (state.to && state.to.faction) || null;
    var spec = {
      id: route.id + '-live', kind: 'trader', cls: route.cls,
      className: route.className, name: route.name, faction: faction,
      size: route.size, color: route.color, accel: (route.accel || 0.002) * 2.5,
      liftedFrom: route, manifest: state.manifest,
      rail: { type: 'lifted' },
      live: {
        pos: V.clone(state.pos), vel: V.clone(state.vel),
        fwd: V.clone(state.fwd), up: V.clone(state.up), right: V.clone(state.right),
        phase: 'live', route: route, manifest: state.manifest
      },
      mode: 'breakoff', modeSince: 0
    };
    /* Lifted while adrift (upkeep.js): no reaction mass, so no fleeing.
     * Sim.steerNpc coasts her until somebody fuels her. */
    if (state.adrift) { spec.adrift = true; spec.live.adrift = true; }
    spec.reg = route.reg || (global.Sim.regCode ? global.Sim.regCode(route.id) : null);
    spec.live.reg = spec.reg;
    spec.live.spec = spec; spec.live.kind = 'trader';
    spec.live.id = spec.id; spec.live.name = spec.name;
    spec.live.cls = spec.cls; spec.live.className = spec.className;
    spec.live.size = spec.size; spec.live.color = spec.color;
    spec.live.faction = spec.faction;
    patrols.push(spec);
    sys._ships = null;
    sys._traffic = null;         // the route list just changed shape
    return spec;
  }

  function reapLifted(sys) {
    var patrols = sys.patrols || [];
    for (var i = patrols.length - 1; i >= 0; i--) {
      var s = patrols[i];
      if (s.liftedFrom && !s.live && !s.dead) {
        /* back on the timetable — unless her captain has joined you since
         * (favours.js), in which case the lane is not hers any more */
        s.liftedFrom.suppressed = !!s.liftedFrom.joined;
        patrols.splice(i, 1);
        sys._ships = null;
        sys._traffic = null;
      }
    }
  }

  /* ---- damage ----------------------------------------------------------- */

  /* ---- where a hit landed, for the things that draw it -------------------
   * The single seam between the combat model and every impact effect. It
   * records a DIRECTION rather than a point: a unit vector in world space
   * from the ship's centre toward whatever hit it, which is all the renderer
   * needs to find the spot on a hull or a shell and is the one thing that
   * stays meaningful while the ship keeps flying. A stored world point would
   * be half a kilometre astern within a second at combat speeds — the same
   * bug the beam muzzles had.
   *
   * SHORT AND CAPPED. These live for the length of an animation, not for the
   * length of a fight, and a ship under sustained beam fire takes a hit every
   * frame. Oldest out first, four at a time, which is more than the eye can
   * separate anyway.
   *
   * STAMPED IN REAL SECONDS, NOT SIM SECONDS, and this file already says why
   * a few hundred lines down: "the BEAM's fade stays on real time, because a
   * flash is for the player's eyes." An impact flare is the same kind of
   * thing. Sim time is the wrong clock for it — it runs at up to 500x, so a
   * half-second animation stamped in sim seconds would be over inside one
   * frame the moment anything was compressed.
   *
   * `spec.lastHitAt` deliberately stays on SIM time, because what it gates is
   * the shield's regeneration delay, and that is a delay in the world rather
   * than in the eye. Two clocks, two jobs; the only mistake would be using
   * one for both.
   *
   * Nothing here is seeded, and nothing here needs to be: an impact is a
   * consequence of a shot that has already happened, so replaying the shot
   * replays the impact. There is no draw to get wrong. */
  var MAX_IMPACTS = 4;

  function nowSec() {
    return (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
  }

  function markImpact(target, from, split, t) {
    if (!target || !split) return;
    /* A shot that delivered nothing gets no flare. `splitDamage` returns a
     * zero split for a pion that has run out of envelope, and without this
     * line the shell would light up for a hit that did not happen — which is
     * the worst kind of tell, because the player would learn to trust it. */
    if (!(split.shield > 0) && !(split.hull > 0)) return;
    var at = target.live ? target.live.pos : target.pos;
    var dir = null;
    if (from && at) {
      var d = V.sub(from, at), l = V.len(d);
      if (l > 1e-9) dir = V.scale(d, 1 / l);
    }
    /* No direction to be had — a missile, or a shot from something that has
     * already stopped existing. Facing the camera is the honest fallback:
     * the flare is a thing that happened to this ship, and putting it
     * somewhere arbitrary on the far side would hide it for no reason. */
    var list = target.impacts || (target.impacts = []);
    list.push({
      dir: dir, at: nowSec(),
      shield: split.shield, hull: split.hull,
      /* Which of the two effects this is. A shot fully soaked flares on the
       * shell; one that came through blooms on the plating; one that did
       * both does both, which is exactly what a shield failing looks like. */
      soaked: split.shield > 0, through: split.hull > 1e-9
    });
    while (list.length > MAX_IMPACTS) list.shift();
    /* AND IT STAYS ON THE HULL (scars.js, 2026-11-20): hot metal where it
     * came through, and past enough damage in one place, a breach. Sim
     * time, because a cooling plate and an emptying compartment are the
     * world's state, not a light. */
    if (split.hull > 1e-9 && global.Scars && typeof t === 'number') {
      var fr = target.live && target.live.fwd ? target.live : target;
      var hm = target.hullMax || (target.live ? 50 : 100);
      global.Scars.add(target, fr, dir, split.hull / hm, t,
                       String(target.id || target.name || 'ship'));
    }
  }

  /* `delivery` and `from` are both additive and both optional. A missile
   * passes neither — it has no variety and detonates on contact rather than
   * arriving from anywhere in particular — and gets a flat split and a
   * bloom on the hull's own centre, which is the truth about a missile. */
  /* `by` (2026-10-31, NPC aggression): the ship that fired, when it was not
   * you. Everything that books a shot to YOU - the heat attribution, the
   * crime, the captain's memory - is skipped, and the victim answers HER
   * attacker rather than you (aggression.js). */
  function damageNpc(sys, G, spec, dmg, t, hooks, delivery, from, by) {
    /* NOTHING HURTS A SHIP ON YOUR OWN WING YET (wing.js, 2026-12-23).
     * Stage 1 of Follow me has her fly beside you and no more. Your own
     * fire (no `by`: a gun, a missile, a rocket, a torpedo's blast) passes
     * her by, and so does another ship's (`by`): nobody aims at her, and
     * a stray hit would otherwise run the whole of an NPC's answer on her
     * (aggression.js onNpcHit turns her to chase the one who fired; at no
     * hull, killNpc leaves a wreck and loot of a ship that is still a
     * record in your fleet). How she is hit, fights and is lost is stage
     * 2, with Astra's rulings on it: the crew's pod, and who is to blame.
     *
     * AND YOUR OWN SHOT DOES NOTHING TO A POD OF YOURS (2026-12-28,
     * shippod.js). The pod a lost ship of yours leaves is a ship in the
     * patrols too, with your people in it. A shot with no `by` is yours
     * and passes it by; one from another ship reaches damageNpcBy, which
     * hands it to the pod's own answer. A follower is still shielded from
     * every shot, as above, until the task that lets her be hit.
     *
     * ANOTHER SHIP'S FIRE NOW REACHES HER (2026-12-28, the last task of
     * Follow me stage 2). The heading above was true of stage 1 and is
     * kept for what it explains: every reason it gives for shielding her
     * from another ship's shot has since been answered. Somebody does aim
     * at her now (wingfight.js aimAt: the attacker she hit last); a hit on
     * her runs none of an NPC's answers (damageNpcBy hands it to
     * WingFight.onHit and returns); and at no hull she is not killNpc's,
     * she is lost (WingFight.lost: no record, a pod, no wreck and no
     * loot). So the guard came off last, when everything a hit can lead
     * to existed, and it is one line for a follower and a pod alike.
     *
     * YOUR OWN FIRE IS STILL EXCLUDED, for both. The owner's concern
     * (2026-12-23) is a ship lost by accident, and a stray shot of yours
     * in a fight she is in beside you is the likeliest accident there is.
     *
     * A build with no wingfight.js has nothing to take her hit, so there
     * she is as stage 1 left her and nothing reaches her at all. */
    if (spec && (spec.follower || spec.pod) && !by) return 0;
    if (spec && spec.follower && !(global.WingFight && global.WingFight.onHit)) return 0;
    if (by) return damageNpcBy(sys, G, spec, dmg, t, hooks, delivery, from, by);
    npcHull(spec);
    npcShield(spec);
    /* YOUR OWN SHOT, REMEMBERED THREE WAYS (2026-12-28, Follow me stage 2;
     * wingfight.js reads all three).
     *  - `firedOnByYou`, on the ship: a ship on your wing will not fire on
     *    the law until you have, and that is asked a ship at a time
     *    (WingFight.mayFire). The name is not `firedOn`, which is older
     *    and means something else: you shot a ship that had struck
     *    (below, read by boarding.js).
     *  - `lastHitBy` is cleared: the last to hit her was you, not whoever
     *    damageNpcBy wrote there. Its one reader outside this file
     *    (main.js, the tube) tests it for truth.
     *  - `G.lockFiredOn`, when she is the ship you have locked: the second
     *    way a follower finds her fight (WingFight.engages). It is written
     *    here, on the hit, because a hit is the only place the game knows
     *    which ship a shot of yours was at: fireOne takes the nearest ship
     *    in the nose cone, not the lock. It carries the star because a
     *    patrol's id is reused from star to star. Not saved; a jump and
     *    Save.blank clear it. */
    spec.firedOnByYou = t;
    spec.lastHitBy = null;
    if (G && G.navTarget && G.navTarget.kind === 'ship' && G.navTarget.id === spec.id) {
      G.lockFiredOn = { id: spec.id, star: G.here && G.here.id, t: t };
    }
    /* You shot a ship that had given up. She takes no more orders from you
     * (boarding.js struck). */
    var justStruck = spec.surrendered && t - (spec.disabledAt || 0) < STRIKE_GRACE_S;
    if (spec.surrendered && !justStruck) spec.firedOn = true;
    var split = splitDamage(spec.shieldHp, dmg, delivery);
    spec.shieldHp -= split.shield;
    spec.hullHp -= split.hull;
    spec.lastHitAt = t;
    /* When the shield next starts refilling. Pushed back by every hit, so a
     * ship under sustained fire never recovers a point of it — the same
     * shape the player's regenDelay has. */
    spec.shieldIdleAt = t + MODULES.shield.regenDelay;
    markImpact(spec, from, split, t);

    /* A shot is energy arriving, and some of it stays as heat. This is what
     * turns the new NPC thermal model into something the player can USE
     * rather than something that only ever happens to them.
     *
     * WHAT IT ADDS TO THE DELIVERY MODEL, and it is a third axis for free.
     * `vsShield` and `vsHull` already say what a pulse, a burst and a beam
     * are good against. THERMAL_SHARE says what they leave behind. A beam
     * is a sustained energy dump and heats most; a pulse is impulse and
     * heats least. So the beam-then-pulse pairing the delivery model was
     * built to reward now has a second reason to exist: the beam cooks the
     * hull while the pulse opens it, and against a pirate carrying a cheap
     * crate that is a genuine third way to win a fight.
     *
     * Attributed. `heatBy` is what decides whether a hull that cooks to
     * death is a kill or an accident, and this is the line that makes the
     * player the answer. */
    var share = THERMAL_SHARE[(delivery && delivery.variety) || ''];
    if (share === undefined) share = THERMAL_DEFAULT;
    if (split.hull > 0 && share > 0) {
      addNpcHeat(spec, split.hull * share * THERMAL_GAIN, 'player');
    }

    /* Being shot at is an argument everybody understands. Armed ships turn
     * and fight; unarmed ones run. Either way the crime clock starts. */
    if (justStruck) {
      /* The shot was on its way, or the beam still on her, when she gave up:
       * she has not stopped giving up because of it. */
    } else if (spec.kind === 'trader' || spec.cls === 'shuttle') {
      /* A merchantman still RUNS — it is not going to win and it knows it
       * — but if it has a gun it fires while it goes. `defending` is
       * deliberately not `hostileToPlayer`: it shoots, it does not hunt,
       * and it will still break off the moment it can. */
      spec.mode = 'breakoff';
      if (isArmedNpc(spec)) spec.defending = true;
    } else {
      spec.mode = 'attack';
      spec.hostileToPlayer = true;
    }
    /* What she was doing when you hit her, for aggression.js: helping a
     * victim, or getting in the way of an arrest. Before the crime, which
     * reads `fugitive`. */
    if (global.Aggression && global.Aggression.onPlayerHit) global.Aggression.onPlayerHit(sys, G, spec, t, hooks);
    crime(sys, G, t, 'assault', spec, hooks);

    if (spec.hullHp <= 0) { killNpc(sys, G, spec, t, hooks); return; }

    /* Her drive, and her nerve (boarding part 3, 2026-10-31). */
    if (driveHit(spec, split.hull, from)) disableNpc(sys, G, spec, 'drive', t, hooks);
    else if (!spec.disabled && beatenSurrender(spec, G, sys, t)) disableNpc(sys, G, spec, 'surrender', t, hooks);
  }

  /* ONE SHIP SHOOTING ANOTHER (2026-10-31). The same hull, shield, heat and
   * drive model as your own guns; none of the bookkeeping that makes a shot
   * YOURS. The victim's answer is aggression.js's business (Aggression.
   * onNpcHit): a merchantman runs from her attacker, anything armed turns
   * on it. Nobody files a crime against you for a fight you were not in. */
  function theName(sp) { var n = (sp && sp.name) || 'ship'; return /^the /i.test(n) ? n : 'the ' + n; }
  function TheName(sp) { var n = theName(sp); return n.charAt(0).toUpperCase() + n.slice(1); }
  function damageNpcBy(sys, G, spec, dmg, t, hooks, delivery, from, by) {
    if (!spec || spec.dead) return;
    npcHull(spec);
    npcShield(spec);
    var split = splitDamage(spec.shieldHp, dmg, delivery);
    spec.shieldHp -= split.shield;
    spec.hullHp -= split.hull;
    spec.lastHitAt = t;
    spec.lastHitBy = by;
    spec.shieldIdleAt = t + MODULES.shield.regenDelay;
    markImpact(spec, from, split, t);
    /* A POD IS NOT A SHIP THAT ANSWERS (2026-12-28, shippod.js). The hit
     * is taken and marked as any hit is (above), and that is all of it
     * that is a ship's: no heat, nobody to turn on whoever fired
     * (aggression.js onNpcHit would give it a target and a mode), no
     * drive to lose, no surrender, and no killNpc, so no wreck and no
     * loot of something with your people in it. What a hit means to a pod
     * is the pod's own business. This went in with the guard in
     * damageNpc, so there is no build in which another ship's stray shot
     * runs a ship's answers on a pod. */
    if (spec.pod) {
      if (global.ShipPod && global.ShipPod.onHit) global.ShipPod.onHit(sys, G, spec, by, t, hooks);
      return;
    }
    /* NOR IS A SHIP ON YOUR WING (2026-12-28, wingfight.js onHit). The
     * hit is taken and marked as any hit is (above): shield, hull, when,
     * by whom, and where on her plating. Then it is hers, and this return
     * is the explicit handling of every path below, each of which would
     * be wrong for her:
     *   - addNpcHeat: she cannot cook, and a hull cooked by another ship
     *     is marked dead with no kill and no loss at all (npcThermal);
     *   - Aggression.onNpcHit: its trader branch would have a Wren on
     *     your wing call for help, weigh surrender or dump cargo, and its
     *     last line would set an armed one to chase whoever fired. She
     *     never starts a fight and never leaves the formation;
     *   - the skirmish clamp: she is in nobody's border clash;
     *   - driveHit and disableNpc: Wing.sync never clears `disabled`, so
     *     she would coast for good;
     *   - beatenSurrender: she does not strike to anybody;
     *   - killNpc: a wreck and loot of a ship that is a record in your
     *     fleet. At no hull she is lost instead (WingFight.lost).
     * damageNpc does not send a follower here unless WingFight is there
     * to take the hit. */
    if (spec.follower) {
      global.WingFight.onHit(sys, G, spec, by, t, hooks);
      return;
    }
    var share = THERMAL_SHARE[(delivery && delivery.variety) || ''];
    if (share === undefined) share = THERMAL_DEFAULT;
    if (split.hull > 0 && share > 0) addNpcHeat(spec, split.hull * share * THERMAL_GAIN, by.id || null);
    /* A border clash between rival patrols is not a war: it never knocks
     * a drive out or a hull open - the beaten one withdraws (aggression.js
     * withdraw), and the lanes keep their patrols. */
    var clash = spec.skirmish && spec.target === by;
    if (global.Aggression && global.Aggression.onNpcHit) global.Aggression.onNpcHit(sys, G, spec, by, t, hooks);
    /* A SHIP ON YOUR WING IS NOT SOMEBODY ELSE (2026-12-28, Follow me
     * stage 2; wingfight.js fire). The owner's ruling of 2026-12-23 is
     * that what a ship of yours does in a fight is booked to you. So her
     * hit is an assault of yours, filed through the same `crime` your own
     * shot goes through, after the victim has answered her (above), as
     * your own shot's is filed after onPlayerHit. `crime` already lets a
     * pirate, a fugitive and a ship that fired on you go, and files one
     * report per victim and act, so a ship you both hit is one assault
     * and not two. Everything else about the hit stays hers: the victim
     * remembers her (`lastHitBy`) and turns on her, not on you, and it is
     * not "your shot" for the question of whether you have fired on the
     * law (`firedOnByYou`, damageNpc). */
    if (by.follower) crime(sys, G, t, 'assault', spec, hooks);
    if (clash) { if (spec.hullHp < 1) spec.hullHp = 1; return; }
    if (spec.hullHp <= 0) { killNpc(sys, G, spec, t, hooks, by); return; }
    if (driveHit(spec, split.hull, from)) disableNpc(sys, G, spec, 'drive', t, hooks, by);
    else if (!spec.disabled && beatenSurrender(spec, G, sys, t)) disableNpc(sys, G, spec, 'surrender', t, hooks, by);
  }

  /* ---- KNOCKING HER DRIVE OUT (boarding part 3, 2026-10-31) ---------------
   * Astra: a ship ends up disabled "both ways" - her drive can be knocked
   * out, and crews that would rather live can surrender before that. Asked
   * how the drive goes, she chose hull damage with aim: the drive fails
   * once the damage it has taken reaches DRIVE_FAIL of her hull (so about
   * a third of her hull left, if every hit is anywhere), and a hit from
   * astern - on her engines - counts double toward it. Crippling rather
   * than killing is a choice you fly for.
   *
   * DISABLED she is a lifted spec that coasts under gravity with her drive
   * cold (sim.js steerNpc treats `disabled` like a dead tank), keeps her
   * guns if she has any, and can be boarded by force (boarding.js). */
  var DRIVE_FAIL = 0.67;
  var AFT_COS = -0.5;                  // within 60 degrees of dead astern
  var STRIKE_GRACE_S = 5;              // s after she strikes that a hit is not firing on a beaten ship
  var SURRENDER_HULL = 0.6;            // below this much hull she weighs it up
  var NEVER_DISABLED = { capital: true, carrier: true };

  /* A seeded 0..1 per ship and per question. Salt first, and an avalanche
   * tail, because FNV does not carry a last-character change upward (the
   * wake-arc bug, SLIPSPACE-TODO "a hash is not automatically a hash"). */
  function roll01(salt, id) {
    var s = salt + '|' + id, h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function driveHit(spec, hull, from) {
    /* A drive cut to surrender can still be shot out: she can light it again
     * when you order her alongside (boarding.js), until it is. */
    if (!(hull > 0) || (spec.disabled && spec.disabled !== 'surrender') || NEVER_DISABLED[npcClass(spec)]) return false;
    npcHull(spec);
    var live = spec.live, k = 1;
    if (from && live && live.pos && live.fwd) {
      var d = V.sub(from, live.pos), l = V.len(d);
      if (l > 1e-9 && V.dot(d, live.fwd) / l < AFT_COS) k = 2;
    }
    spec.driveDmg = (spec.driveDmg || 0) + hull * k;
    return spec.driveDmg >= DRIVE_FAIL * (spec.hullMax || 50);
  }

  /* How likely a crew is to give up rather than be shot to pieces: a
   * merchantman most, a pirate seldom, the law and the Navy never. */
  function surrenderBase(spec) {
    if (!spec || NEVER_DISABLED[npcClass(spec)]) return 0;
    if (spec.kind === 'police' || spec.kind === 'navy' || spec.cls === 'navy' || spec.cls === 'cutter') return 0;
    if (spec.kind === 'pirate') return 0.12;
    if (spec.kind === 'merc') return 0.25;
    /* A liner strikes soonest of anyone: lives aboard outweigh the hold
     * (claude/ship-ai-profiles.md, "surrender base 0.9"). */
    var SA = global.ShipAI;
    if (SA && SA.civilRole && SA.civilRole(spec) === 'passenger') return 0.9;
    return isArmedNpc(spec) ? 0.45 : 0.7;
  }
  /* How her mood moves it (shipai.js slice 3): frightened, likelier;
   * angered, much less. 1 for anyone the ship AI has no say over. */
  function moodStrike(spec, G, sys, t) {
    var SA = global.ShipAI;
    return SA && SA.strikeFactor && G ? SA.strikeFactor(G, sys, spec, t) : 1;
  }
  /* Asked once, the first time her hull falls under SURRENDER_HULL. */
  function beatenSurrender(spec, G, sys, t) {
    if (spec.disabled || spec.surrenderWeighed) return false;
    npcHull(spec);
    if (!(spec.hullHp < SURRENDER_HULL * (spec.hullMax || 50))) return false;
    spec.surrenderWeighed = true;
    return roll01('beaten', spec.id) < Math.min(0.97, surrenderBase(spec) * moodStrike(spec, G, sys, t));
  }

  /* A SHIP ON YOUR WING BEATS HER FOR YOU (2026-12-28, Follow me stage 2).
   * `by` used to mean one thing: somebody else's fight, so the beaten
   * ship is that somebody's prize (`disabledBy`) and takes no orders from
   * you (boarding.js: "she gave up to <them>, not to you"). A ship of
   * yours is not somebody else. When `by` is a follower she is kept only
   * for the words (`wing`), and the rest runs as if you had done it: no
   * `disabledBy`, so a ship she forces to strike has struck to you
   * (Boarding.struck) and comes alongside when you order it, and the
   * line goes in your journal with her name at the front of it. The
   * victim's own surrender call is hers to make and is unchanged. This
   * covers the surrender Aggression.onNpcHit asks for with her as `by`. */
  function disableNpc(sys, G, spec, why, t, hooks, by) {
    if (!spec || (spec.disabled && !(spec.disabled === 'surrender' && why === 'drive'))) return;
    var wing = by && by.follower ? by : null;
    if (wing) by = null;
    var said = wing || by;
    /* She had given up already, and now she cannot come to you either. */
    if (spec.disabled) {
      spec.disabled = 'drive'; spec.disabledAt = t; spec.mode = 'disabled'; spec.modeSince = 0; spec.ease = null;
      if (spec.live) { spec.live.disabled = 'drive'; spec.live.throttle = 0; }
      if (hooks && hooks.say && spec.live && G.ship && G.ship.pos && V.dist(spec.live.pos, G.ship.pos) < WITNESS_RANGE) {
        hooks.say((said ? (said.name || 'A ship') + ' has knocked out ' + theName(spec) + '\'s drive' : TheName(spec) + '\'s drive is out') + '  -  she is dead in space', 6);
      }
      return;
    }
    spec.disabled = why;
    spec.disabledAt = t;
    spec.surrendered = why === 'surrender';
    spec.mode = 'disabled'; spec.modeSince = 0;
    /* Surrendered, she stops shooting; knocked out, she keeps her guns and
     * whatever she thought of you. */
    if (spec.surrendered) { spec.hostileToPlayer = false; spec.defending = false; }
    if (spec.live) { spec.live.disabled = why; spec.live.throttle = 0; }
    /* Somebody else's fight: said only if you are close enough to see it,
     * and nothing goes in your log as your doing. */
    if (by) {
      spec.disabledBy = by;
      if (spec.surrendered) spec.target = null;
      if (hooks && hooks.say && spec.live && G.ship && G.ship.pos && V.dist(spec.live.pos, G.ship.pos) < WITNESS_RANGE) {
        hooks.say((by.name || 'A ship') + (why === 'surrender' ? ' has forced ' + theName(spec) + ' to strike'
                                                              : ' has knocked out ' + theName(spec) + '\'s drive'), 5);
      }
      return;
    }
    if (hooks && hooks.say) {
      hooks.say(why === 'surrender'
        ? (spec.name || 'She') + ' on an open channel: "Enough! We are cutting our drive. Come aboard, nobody needs to get hurt."'
        : wing ? (wing.name || 'Your ship') + ' has knocked out ' + theName(spec) + '\'s drive  -  she is dead in space. Close to under 150 m to board her.'
        : TheName(spec) + '\'s drive is out  -  she is dead in space. Close to under 150 m to board her.', 7);
    }
    /* theName, not 'The ' + name: a ship called "The Scrag" read
     * "The The Scrag's drive is out" (seen 2026-11-22, probe-flights). */
    if (wing) {
      jot(G, 'crime', (wing.name || 'Your ship') + (why === 'surrender' ? ' forced ' + theName(spec) + ' to strike'
                                                                       : ' knocked out ' + theName(spec) + '\'s drive'));
    } else {
      jot(G, 'crime', (why === 'surrender' ? TheName(spec) + ' surrendered and cut her drive'
                                            : 'Knocked out ' + theName(spec) + '\'s drive'));
    }
  }

  /* "Heave to and stand by to be boarded", over the band, with a gun on
   * her. The act is a demand (the crime is the asking, as demandFrom has
   * it); the answer is seeded per ship and per minute, so asking again at
   * once gets the same answer. Damage she has taken and guns she lacks
   * make her likelier to say yes. */
  var SURRENDER_RANGE_KM = 60;
  function surrenderOdds(sys, G, spec) {
    var p = surrenderBase(spec);
    if (!(p > 0)) return 0;
    npcHull(spec);
    var frac = Math.max(0, Math.min(1, (spec.hullHp || 0) / (spec.hullMax || 50)));
    p += (1 - frac) * 0.45;
    var s = G.ship, armed = !!(s && (s.gun || s.missiles > 0 || (s.fit && Object.keys(s.fit).some(function (k) { return /^hardpoint/.test(k) && s.fit[k]; }))));
    if (!armed) return 0;
    if (spec.hostileToPlayer) p -= 0.15;
    /* Her mood (shipai.js slice 3): a frightened crew strikes sooner, an
     * angered one hardly at all. Read at G.t, the moment you ask. */
    p *= moodStrike(spec, G, sys, G.t);
    return Math.max(0, Math.min(0.95, p));
  }
  function demandSurrender(sys, G, t, contactState, hooks) {
    var s = G.ship;
    var spec = contactState.spec || liftTrader(sys, contactState, t);
    if (!spec) return { ok: false, why: 'No answer.' };
    if (spec.disabled) return { ok: false, why: 'She is already dead in space' };
    var range = V.dist(spec.live ? spec.live.pos : contactState.pos, s.pos);
    if (range > SURRENDER_RANGE_KM) return { ok: false, why: 'Too far out to sound like a threat  -  close to under ' + SURRENDER_RANGE_KM + ' km' };
    crime(sys, G, t, 'demand', spec, hooks);
    var odds = surrenderOdds(sys, G, spec);
    if (!(odds > 0)) {
      var hard = spec.kind === 'pirate' || spec.kind === 'police' || spec.kind === 'navy' || spec.kind === 'merc';
      if (hard && isArmedNpc(spec)) { spec.hostileToPlayer = true; spec.mode = 'attack'; }
      else spec.mode = 'breakoff';
      return { ok: false, why: (spec.name || 'She') + (hard ? ': "Come and take it." Weapons hot.' : ' scans you, finds no guns, and ignores you.') };
    }
    var r = roll01('surrender|' + Math.floor(t / 60), spec.id);
    if (r < odds) {
      disableNpc(sys, G, spec, 'surrender', t, hooks);
      return { ok: true, odds: odds };
    }
    spec.mode = 'breakoff';
    if (isArmedNpc(spec)) spec.defending = true;
    return { ok: false, odds: odds, why: (spec.name || 'She') + ': "Not today." She runs.' };
  }

  /* ---- THE STANDOFF (boarding part 3, 2026-10-31) ---------------------------
   * In her airlock with her outer door forced, her master between you and
   * her inner door. You can lean on her (a gun on your hip and hers holed),
   * talk her round, buy her off, or back off. Astra, on what happens when
   * it goes wrong: "They fight back" — her people throw you out of the
   * lock, dog the door shut behind you, and her gunners open up on your
   * ship. A ship that struck to you when you called on her to heave to has
   * already yielded; there is no standoff with her.
   *
   * Seeded per ship, per way of asking and per minute, like the call to
   * heave to: the same words a second later get the same answer. */
  var REPEL_S = 900;            // s her door stays dogged after she throws you off
  var BACKED_S = 300;           // s, after you backed off of your own accord
  function playerArmed(G) {
    var s = G && G.ship;
    return !!(s && (s.gun || s.missiles > 0 || (s.fit && Object.keys(s.fit).some(function (k) { return /^hardpoint/.test(k) && s.fit[k]; }))));
  }
  function hardCrew(spec) {
    return spec.kind === 'pirate' || spec.kind === 'merc' || spec.kind === 'police' || spec.kind === 'navy';
  }
  function holdValue(sys, spec) {
    var man = holdOf(sys, spec), v = 0, E = global.Economy;
    for (var i = 0; i < man.length; i++) {
      var c = E && E.BY_ID ? E.BY_ID[man[i].cid] : null;
      v += ((man[i].qty || man[i].tonnes) || 0) * Math.max(0, c ? c.base : 0);
    }
    return v;
  }
  /* What she takes to stand aside: a third of what is in her hold, at base
   * price, and never less than a crew would risk a beating for. */
  function standoffPrice(sys, spec) {
    return Math.max(250, Math.round(holdValue(sys, spec) * 0.3 / 10) * 10);
  }
  function standoffOdds(sys, G, spec, how) {
    if (!spec) return 0;
    if (how === 'back') return 1;
    if (how === 'pay') return ((G.ship && G.ship.credits) || 0) >= standoffPrice(sys, spec) ? 1 : 0;
    npcHull(spec);
    var frac = Math.max(0, Math.min(1, (spec.hullHp || 0) / (spec.hullMax || 50)));
    var p;
    if (how === 'threaten') {
      p = 0.5 + (1 - frac) * 0.3 + (playerArmed(G) ? 0.1 : -0.25);
      if (hardCrew(spec)) p -= 0.3;
      if (isArmedNpc(spec)) p -= 0.1;
      return Math.max(0.05, Math.min(0.92, p));
    }
    /* Talking: a merchant crew with no guns would rather not get hurt; a
     * raider would rather hurt you. */
    p = 0.3 + (1 - frac) * 0.15 + (isArmedNpc(spec) ? 0 : 0.2) - (hardCrew(spec) ? 0.2 : 0);
    return Math.max(0.05, Math.min(0.8, p));
  }
  function standoff(sys, G, t, spec, how, hooks) {
    if (!spec) return { ok: false, line: 'There is nobody here.' };
    if (spec.yielded || spec.surrendered) return { ok: true, line: 'Take what you came for.' };
    if (how === 'back') {
      spec.repelledUntil = t + BACKED_S;
      return { ok: false, back: true, line: 'Go on, then. Back to your own ship.' };
    }
    if (how === 'pay') {
      var price = standoffPrice(sys, spec);
      if (!(((G.ship && G.ship.credits) || 0) >= price)) return { ok: false, line: 'You do not have it.', refused: true };
      G.ship.credits -= price;
      spec.yielded = 'paid'; spec.paidOff = price;
      jot(G, 'robbery', 'Paid ' + theName(spec) + '\'s crew ' + price + ' cr to stand aside');
      return { ok: true, price: price, line: 'All right. ' + price + ' and we did not see a thing. Take it and go.' };
    }
    /* Leaning on her, or talking: either way you are in her lock uninvited,
     * which is the robbery you already called in by boarding her. */
    crime(sys, G, t, 'demand', spec, hooks);
    var odds = standoffOdds(sys, G, spec, how);
    var r = roll01('standoff|' + how + '|' + Math.floor(t / 60), spec.id);
    if (r < odds) {
      spec.yielded = how;
      jot(G, 'robbery', (how === 'threaten' ? 'Faced down' : 'Talked round') + ' ' + theName(spec) + '\'s crew in her airlock');
      return { ok: true, odds: odds,
               line: how === 'threaten' ? 'All right! All right. The hold is aft. Take it and get off my ship.'
                                        : 'Fine. Nobody here is paid enough to die for it. Hold is aft.' };
    }
    /* They fight back. */
    spec.repelledUntil = t + REPEL_S;
    spec.yielded = false;
    if (isArmedNpc(spec)) { spec.hostileToPlayer = true; spec.defending = true; }
    jot(G, 'crime', TheName(spec) + '\'s crew threw you out of her airlock');
    return { ok: false, odds: odds, thrown: true,
             line: how === 'threaten' ? 'Wrong ship. Get them out of here!' : 'Nice speech. Out you go.' };
  }

  /* ---- HER CARGO, SHIFTED BY HER OWN CREW (2026-10-31) ----------------------
   * Astra: "Pick, they shift it". You point at a container in her hold; her
   * people manhandle it out of her outer door, one every PUSH_S seconds,
   * and your scoop picks them up out there. What goes out comes off her
   * manifest — the one hold every path reads (holdOf) — and onto the
   * charge at base price, as a robbery's dump does. */
  var PUSH_S = 6;
  function pushCargo(sys, spec, cid, tonnes) {
    if (!spec || !cid || !(tonnes > 0)) return 0;
    var man = holdOf(sys, spec), have = 0;
    for (var i = 0; i < man.length; i++) if (man[i].cid === cid) have += (man[i].qty || man[i].tonnes) || 0;
    var queued = 0;
    (spec.pushQ || []).forEach(function (q) { if (q.cid === cid) queued += q.t; });
    var n = Math.min(tonnes, have - queued);
    if (!(n > 0)) return 0;
    (spec.pushQ = spec.pushQ || []).push({ cid: cid, t: n });
    return n;
  }
  function tickPushes(sys, G, t, hooks) {
    var ps = (sys && sys.patrols) || [];
    for (var i = 0; i < ps.length; i++) {
      var spec = ps[i];
      if (!spec.pushQ || !spec.pushQ.length || spec.dead || !spec.live) continue;
      if (t < (spec.pushNext || 0)) continue;
      /* DOWN THE TUBE, when she is joined to you by one (2026-12-25): her
       * outer hatch has a tube on it, so nothing can be pushed out of it.
       * It goes by hand into your hold, as much as there is room for, and
       * needs no scoop. Nothing moves until the tube is open. */
      var tt = spec.tubeJoined && G.ship ? G.ship.tether : null, room = Infinity;
      if (tt) {
        if (!global.BoardTube || global.BoardTube.phase(tt.rig) !== 'open') continue;
        room = Math.floor((G.ship.cargoCap || 0) - global.Sim.cargoMass(G.ship) + 1e-9);
        if (!(room > 0)) {
          spec.pushQ = [];
          if (hooks && hooks.say) hooks.say('Your hold is full  -  her crew leave the rest where it is', 5);
          continue;
        }
      }
      var q = spec.pushQ.shift(), man = holdOf(sys, spec), took = 0;
      if (q.t > room) { spec.pushQ.unshift({ cid: q.cid, t: q.t - room }); q = { cid: q.cid, t: room }; }
      for (var j = 0; j < man.length && took < q.t; j++) {
        if (man[j].cid !== q.cid) continue;
        var have = (man[j].qty || man[j].tonnes) || 0, n = Math.min(have, q.t - took);
        if (man[j].qty !== undefined) man[j].qty -= n; else man[j].tonnes = have - n;
        took += n;
      }
      for (var z = man.length - 1; z >= 0; z--) if (!((man[z].qty || man[z].tonnes) > 0)) man.splice(z, 1);
      spec.manifest = man;
      spec.pushNext = t + PUSH_S;
      if (!(took > 0)) continue;
      /* Out of her belly: dropCanister shoves it astern of `fwd`, so her up
       * sends it down out of the ramp. */
      var com = global.Economy && global.Economy.BY_ID ? global.Economy.BY_ID[q.cid] : null;
      if (tt) {
        G.ship.cargo[q.cid] = (G.ship.cargo[q.cid] || 0) + took;
        if (global.Sim.refreshShip) global.Sim.refreshShip(G.ship);
        chargeLoot(G, sys, t, spec, took * Math.max(0, com ? com.base : 0), hooks);
        if (hooks && hooks.sound) hooks.sound('scoop');
        if (hooks && hooks.say) hooks.say('Her crew carry ' + Math.round(took) + ' t of ' + (com ? com.name.toLowerCase() : q.cid) +
                                          ' down the tube into your hold' + (spec.pushQ.length ? '  -  ' + spec.pushQ.length + ' more to come' : ''), 5);
        continue;
      }
      var L = spec.live, out = L.up || L.fwd;
      var can = global.Sim.dropCanister(sys, { pos: L.pos, vel: L.vel, fwd: out }, q.cid, took, t);
      /* Pushed by hand, not blown out: 2 m/s, where a jettison is twelve,
       * so they hang below her for your scoop rather than scattering. */
      if (can && out) { can.pos = V.addScaled(L.pos, V.norm(out), -0.03); can.vel = V.addScaled(L.vel, V.norm(out), -0.002); }
      chargeLoot(G, sys, t, spec, took * Math.max(0, com ? com.base : 0), hooks);
      if (hooks && hooks.say) hooks.say('Her crew push ' + Math.round(took) + ' t of ' + (com ? com.name.toLowerCase() : q.cid) +
                                        ' out of her airlock' + (spec.pushQ.length ? '  —  ' + spec.pushQ.length + ' more to come' : '') +
                                        '  —  your scoop can take it', 5);
    }
  }

  /* ---- a hold is a pure function of the ship that carries it --------------
   * killNpc used to invent a pirate's cargo with bare Math.random() at the
   * moment of death, which broke the first doctrine in two separate ways.
   * The same pirate, on the same seed, carried different goods every time it
   * died — and robbing one ALIVE then killing it could disagree about what
   * it had been holding, because only one of those two paths ever invented a
   * manifest at all.
   *
   * Same trick regCode already uses, and for the reason its own comment
   * gives: the ship reads the same forever "without a byte of stored state".
   *
   * SALTED WITH THE SYSTEM SEED, because buildPatrols numbers its specs n0,
   * n1, n2... PER SYSTEM. Unsalted, every system's n3 would carry identical
   * cargo — the sort of pattern a player notices about twenty minutes before
   * they stop trusting the generator. (Corridor drop-outs were the other
   * worry here: their ids are 'drop-' + a slipspace contact id, and those
   * come from `new RNG('galaxy-lane|...')` and `'corridor-hunt|...|window'`,
   * both seeded, so they hash stably across loads too.)
   *
   * BIASED TO LOCAL TRADE, because a pirate's hold is somebody else's cargo
   * and what is worth stealing here is what flies here. sys.traffic already
   * carries every route's manifest, so loot ends up saying something true
   * about where you are: a system running medicine has pirates full of
   * medicine, and that is worth more than a global loot table. */
  var FALLBACK_LOOT = ['medicine', 'computers', 'alloys', 'ores', 'luxuries'];

  function localGoods(sys) {
    if (!sys) return FALLBACK_LOOT;
    if (sys._loot) return sys._loot;
    var seen = {}, out = [], traffic = sys.traffic || [];
    for (var i = 0; i < traffic.length; i++) {
      var legs = [traffic[i].out || [], traffic[i].back || []];
      for (var j = 0; j < legs.length; j++) {
        for (var k = 0; k < legs[j].length; k++) {
          var cid = legs[j][k] && legs[j][k].cid;
          /* Waste is a disposal contract, not loot. Nobody fences it, and a
           * hold full of it is a punishment rather than a prize. */
          if (!cid || cid === 'waste' || seen[cid]) continue;
          seen[cid] = true; out.push(cid);
        }
      }
    }
    /* Sorted, because route order is generation order: if traffic is ever
     * re-ranked, an unsorted list would silently re-index every pirate's
     * hold in the galaxy. */
    out.sort();
    sys._loot = out.length ? out : FALLBACK_LOOT;
    return sys._loot;
  }

  /* DERIVED ONCE, THEN OWNED. The instant anything reads a hold it becomes
   * stored state on the spec — the same lazy pattern npcHull() already uses
   * for hull points — because the moment the player takes cargo off a ship
   * the pure function has stopped being the truth. */
  /* ---- HOW BIG THE PRIZE IS, when the hull's tonnage is known ------------
   *
   * An in-system pirate is a spec off buildPatrols and carries no tonnage
   * figure, so both scales below return 1 and every existing hold and purse
   * in the galaxy hashes to exactly what it hashed to before — the additive
   * discipline, applied to a number rather than to a save field.
   *
   * A LANE HAULER does carry one, because the slipspace timetable sizes each
   * leg. That is what makes the corridor a place where you CHOOSE: the fat
   * contact is worth more and is also the one your interdictor can barely
   * hold, and both halves of that trade read off the same number.
   *
   * MEASURED, NOT PICKED. Sampled across ten galaxy seeds, 2,858 lane legs:
   *
   *     packet 151 t · trader 416 · liner 654 · freighter 1104 · bulker 2717
   *     overall  min 90   p25 289   median 522   p75 1133   max 3592
   *
   * The first attempt at this scaled by 1 + t/900 capped at 3, which handed
   * a median hauler a ten-tonne hold and a 3,600 t bulker twenty — against a
   * Talon that carries 64 t. Two things were wrong with that and only one of
   * them was the size: the ladder was also nearly FLAT, so which contact you
   * chased down the corridor made no difference worth the chase. This is the
   * project's own rule about thresholds — sample the distribution first —
   * caught for once before it shipped rather than after.
   *
   * CARGO is deadweight, and deadweight is roughly what a hauler is. At
   * t/170 against the 3–10 t base draw the ladder comes out at about 4% of
   * all-up mass, which reads:
   *
   *     packet ~12 t · trader ~22 · liner ~32 · freighter ~49 · bulker ~111
   *
   * A packet is scraps, a freighter is a good day, and a bulker is MORE THAN
   * A TALON CAN LIFT — which is the correct feeling for piracy and hands the
   * big hulls a reason to exist without anyone writing a rule. Capped at 20
   * so the top of the range stays inside a Mule's 160 t hold. */
  function cargoScale(spec) {
    var t = spec && spec.tonnes;
    if (!(typeof t === 'number' && t > 0)) return 1;
    return Math.min(20, 1 + t / 170);
  }

  /* MONEY IS NOT DEADWEIGHT. What is in the safe is operating cash, and a
   * bulk hauler does not carry six times a trader's float just because it
   * displaces six times as much. So the purse gets its own, much gentler
   * curve — topping out around 2,500 cr — and the cargo stays the real
   * prize. That is the right emphasis for a game about trade: the payoff for
   * interdicting a freighter should be a hold you then have to go and SELL,
   * not a number that goes up. */
  function purseScale(spec) {
    var t = spec && spec.tonnes;
    if (!(typeof t === 'number' && t > 0)) return 1;
    return 1 + Math.min(2, t / 900);
  }

  function manifestFor(sys, spec) {
    if (!spec) return [];
    /* PRESENCE, NOT LENGTH. This tested `.length` and so could not tell a
     * hold that has never been derived from one that has been emptied — so a
     * robbed ship regenerated a fresh cargo on the very next demand and the
     * hold refilled itself forever. Exactly the shape of the purse bug
     * below, reached from the other side: "derive once, then own it" has to
     * mean owning the answer NOTHING as well. */
    if (spec.manifest) return spec.manifest;
    var goods = localGoods(sys);
    var h = RNG.hashString('hold|' + ((sys && sys.seed) || '?') + '|' +
                           (spec.id || spec.name || '?'));
    /* Three independent draws out of one hash: which commodity, how much of
     * it, and whether there is a second one at all. Shifted rather than
     * re-hashed, so there is one call and one place to look. */
    var k = cargoScale(spec);
    var pick = goods[h % goods.length];
    var man = [{ cid: pick, tonnes: Math.round((3 + ((h >>> 8) % 8)) * k) }];
    if (((h >>> 16) & 3) === 0 && goods.length > 1) {
      var second = goods[(h >>> 20) % goods.length];
      if (second !== pick) {
        man.push({ cid: second, tonnes: Math.round((2 + ((h >>> 24) % 5)) * k) });
      }
    }
    spec.manifest = man;
    return man;
  }

  /* The single read point for "what is this ship carrying", so robbery,
   * death and any future cargo scanner cannot disagree. Traders keep their
   * route-derived manifests, which are better grounded still; the hash only
   * fills in for ships that have no route to inherit one from.
   *
   * A SHIP TORN OUT OF SLIPSPACE IS EXACTLY THAT SHIP, and leaving it out of
   * the fallback is what made the whole interdiction feature end in an empty
   * room: you chase a freighter down a corridor, hold the lock, tear it into
   * deep space — and it reports itself running empty, every time, because it
   * flies an interstellar lane that no system's traffic list has ever heard
   * of and so inherits nothing.
   *
   * The guard is widened to `tornOut` rather than dropped, deliberately. Any
   * manifest-less trader falling back would hand cargo to every ship in the
   * galaxy that is legitimately deadheading, which is a much larger change
   * than this one and not obviously right. Lane haulers are a closed class:
   * they have no route to inherit from and never will. */
  function holdOf(sys, spec) {
    if (!spec) return [];
    /* First, because an owned hold is the truth even when it is empty. */
    if (spec.manifest) return spec.manifest;
    var man = (spec.live && spec.live.manifest) || [];
    if (man.length) return man;
    if (spec.kind !== 'pirate' && !spec.tornOut) return man;
    return manifestFor(sys, spec);
  }

  /* WHAT IS IN THE SAFE, and it is in there ONCE.
   *
   * Derived, not rolled: a ship carries the money it carries, and re-demanding
   * after a reload should not be a way to reroll the payout. Same hash family
   * as the hold, different salt.
   *
   * But derived is only half of it. The purse was a pure function read fresh
   * on every demand, which meant a torn-out freighter paid out its full purse
   * every time you asked and a successful interdiction was an unlimited
   * supply of credits — you never had to fly anywhere again. So it follows
   * the hold's doctrine to the end: DERIVE ONCE, THEN OWN IT. The moment the
   * money changes hands the pure function has stopped being the truth, and
   * what is left on the spec is the truth instead.
   *
   * Scaled by hull tonnage, but on purseScale's gentle curve rather than the
   * hold's — see the note there for why money and deadweight are not the
   * same quantity. */
  function purseOf(sys, spec) {
    if (!spec) return 0;
    if (typeof spec.purse === 'number') return spec.purse;
    var base = 150 + (RNG.hashString('purse|' + ((sys && sys.seed) || '?') +
                                     '|' + (spec.id || spec.name || '?')) % 701);
    spec.purse = Math.round(base * purseScale(spec));
    return spec.purse;
  }

  /* Cargo of hers that will not arrive because of you. */
  function toldOfWar(G, sys, spec, man, t, hooks) {
    var ST = global.ShipTrade;
    if (!ST || !ST.lostCargo || !G) return;
    var w = ST.lostCargo(G, sys, spec, (man || []).map(function (m) { return { cid: m.cid, qty: m.qty || m.tonnes || 0 }; }), t);
    if (w && hooks && hooks.say) hooks.say(w, 7);
  }

  /* A KILL BY A SHIP ON YOUR WING IS YOURS (2026-12-28, Follow me stage
   * 2). `by` used to mean only "somebody else's kill": nothing in your
   * journal, no crime, no friend blaming you, no credit. A follower is
   * the exception, by the owner's ruling of 2026-12-23 that what a ship
   * of yours does is booked to you. `wing` is her when she fired. The
   * kill is written once in your journal with her name on it, said once
   * in her name, and then the tail your own kill runs is run: the help
   * you gave a victim, the dead ship's friend, and the kill charge or
   * the pirate credit. `killedBy` still names her. There is no cash
   * bounty for a kill in this game; what "a bounty she earns" comes to
   * is the pirate-mark credit and the standing, both yours. */
  function killNpc(sys, G, spec, t, hooks, by) {
    spec.dead = true;
    var wing = by && by.follower ? by : null;
    if (by) spec.killedBy = by;
    if (wing) jot(G, 'kill', (wing.name || 'Your ship') + ' destroyed ' + (spec.kind === 'pirate' ? 'the pirate ' : 'the ') + (spec.name || 'ship'));
    else if (!by) jot(G, 'kill', 'Destroyed ' + (spec.kind === 'pirate' ? 'the pirate ' : 'the ') + (spec.name || 'ship'));
    var at = spec.live ? spec.live.pos : null;
    var vel = spec.live ? spec.live.vel : V.zero();

    if (at) {
      var blast = {
        pos: V.clone(at), at: (typeof performance !== 'undefined' ? performance.now() : 0),
        size: (spec.size || 0.06) * 30, vel: V.clone(vel), t: t
      };
      (G.explosions = G.explosions || []).push(blast);
      /* Her own hull, in pieces, and the fire (wreck.js, 2026-12-31). A
       * picture only: the plates and the salvage are still spawnDebris's,
       * below. Without the module the blast is the plain one it was. */
      if (global.Wreck) global.Wreck.from(G, sys, spec, blast, t);

      /* The hold spills. Same canisters the airlock makes, so the scoop,
       * the scanner and the expiry clock all already work on them. */
      /* Traffic manifests quote quantity as `qty`; the test dummies and the
       * player quote `tonnes`. Reading only one of them made every real
       * freighter "run empty" — a bug only a live robbery could show. */
      /* A pirate flies no route and so no manifest, but it has been robbing
       * people — the hold is somebody else's cargo and it spills like
       * anyone's. holdOf derives that hold from the ship's own id, so the
       * same wreck always throws the same goods. */
      var man = holdOf(sys, spec);
      var dropped = 0;
      for (var i = 0; i < man.length && dropped < 3; i++) {
        var amount = man[i] && (man[i].qty || man[i].tonnes) || 0;
        if (!(amount > 0)) continue;
        /* The scatter direction is derived too, and from the same hash as
         * the hold: a replayed kill should throw its canisters the same way
         * it did the first time. */
        var sc = RNG.hashString('spill|' + (spec.id || '?') + '|' + i);
        var fake = { pos: at, vel: vel,
                     fwd: { x: ((sc & 255) / 255) - 0.5,
                            y: (((sc >>> 8) & 255) / 255) - 0.5, z: 0.2 } };
        global.Sim.dropCanister(sys, fake, man[i].cid,
                                Math.max(1, Math.round(amount * 0.3)), t);
        dropped++;
      }

      /* AND THE SHIP ITSELF COMES APART. The explosion above has been
       * standing in for this since combat existed — a pair of expanding
       * rings and then nothing, as though the hull had been deleted rather
       * than destroyed.
       *
       * What the wreck carries is what the hold did NOT spill as intact
       * cargo: three lines go out as canisters, and the rest of the manifest
       * is aboard when it breaks up, so it comes off as salvage on the
       * shards. Nothing is created and nothing is counted twice — the same
       * hold, split between what survived the blast in its crate and what
       * did not.
       *
       * Keyed on the victim's id, so a replayed kill throws the same pieces
       * the same way. spawnDebris owns that; this only has to hand it
       * something stable to hash. */
      if (global.Sim && global.Sim.spawnDebris) {
        global.Sim.spawnDebris(sys, spec.id || spec.name || 'wreck',
                               at, vel, spec.size, t, man.slice(dropped));
      }
    }

    /* Your kill: her port goes without the whole hold (ShipTrade.lostCargo,
     * 2026-12-26). A kill by a ship on your wing is yours too, and nothing
     * else books it: aggression.js is asked only about somebody else's. A
     * pirate's kill is booked there. */
    if (!by || wing) toldOfWar(G, sys, spec, holdOf(sys, spec), t, hooks);

    /* A destroyed victim never files its report. This one line is the
     * user's whole witness doctrine: silence the call and there is no
     * response, however dark the deed. */
    spec.distressAt = null;

    if (spec.liftedFrom) { spec.liftedFrom.dead = true; spec.liftedFrom.diedAt = t; }
    /* A dead ship carries no more news (rumours.js): when, so a rumour she
     * had already passed on still travels, and one she had not dies with
     * her. The counter tells the rumour cache the timetable has changed. */
    spec.diedAt = t;
    sys._rumourGen = (sys._rumourGen || 0) + 1;
    if (global.Rumours && global.Rumours.onDeath) global.Rumours.onDeath(G, sys, t);
    /* SOMEBODY ELSE'S KILL: no crime of yours, no friend blaming you, no
     * credit. Said if you were near enough to see the flash. (Not a ship
     * on your wing, 2026-12-28: hers is said here and then falls through
     * to your own tail below.) */
    if (wing) {
      if (hooks && hooks.say) hooks.say((wing.name || 'Your ship') + ' destroyed ' + theName(spec), 5);
    } else if (by) {
      if (global.Aggression && global.Aggression.onNpcKill) global.Aggression.onNpcKill(sys, G, spec, by, t, hooks);
      if (hooks && hooks.say && at && G.ship && G.ship.pos && V.dist(at, G.ship.pos) < WITNESS_RANGE) {
        hooks.say((by.name || 'A ship') + ' destroyed ' + theName(spec), 5);
      }
      spec.live = null;
      sys._ships = null;
      if (hooks && hooks.sound && at && G.ship && G.ship.pos && V.dist(at, G.ship.pos) < WITNESS_RANGE) hooks.sound('explosion');
      return;
    }
    /* A raider that was coming for a side's supply line (supply.js), yours
     * or your wing's kill: the raid is off, and you are told. */
    if (global.Supply && G.galaxy && G.here) {
      var off = global.Supply.fought(G.galaxy, G, G.here, spec, t);
      if (off && hooks && hooks.say) hooks.say(global.Supply.word(G.galaxy, off), 8);
    }
    /* Helping a victim (aggression.js): before the crime and the credit. */
    if (global.Aggression && global.Aggression.onPlayerKill) global.Aggression.onPlayerKill(sys, G, spec, t, hooks);
    /* Her friend knows who did it (favours.js). Before the crime is
     * booked, so the friend's memory is keyed to the colours you wore. */
    if (global.Favours && global.Favours.died) global.Favours.died(G, sys, spec, t);
    if (spec.kind !== 'pirate') {
      var charge = spec.kind === 'tender' ? 'killTender'
                 : spec.kind === 'navy' ? 'killNavy'
                 : spec.kind === 'police' ? 'killPolice'
                 : spec.cls === 'liner' ? 'killLiner'
                 : 'kill';
      crime(sys, G, t, charge, spec, hooks);
      /* AND NO TENDER EVER COMES AGAIN. Counted rather than flagged, saved
       * with the career, reset only by a new one — see startRescue. */
      if (charge === 'killTender') G.tenderKills = (G.tenderKills || 0) + 1;
    } else {
      /* Nobody will miss it — but people will hear about it. A pirate
       * kill goes on the public record that captains read you by. */
      if (global.Captains) global.Captains.bumpRecord(G, 'pirateKills', 1, { sys: sys, ship: spec, t: t });
      /* And it counts against a pirate mark, from anywhere (Phase 18). */
      creditPirateKill(G, spec, t, hooks);
      /* Her kill has been said already, in her name. */
      if (!wing && hooks && hooks.say) hooks.say('Pirate destroyed — nobody will miss it', 4);
    }

    spec.live = null;
    sys._ships = null;
    if (hooks && hooks.sound) hooks.sound('explosion');
  }

  /* `delivery` and `from` are additive here for the same reasons they are on
   * damageNpc, and they matter more: this is the ship the player is sitting
   * inside, and the direction is what lets the cockpit put the flare on the
   * right piece of canopy. NPC guns carry no variety, so the split is flat
   * until something out there mounts a real laser. */
  /* `by` (2026-12-28, Follow me stage 2) is additive and optional too: the
   * ship that fired, as her spec or her id. When it is given the hit is
   * remembered as G.hitBy = { id, star, t }, which is how a ship on your
   * wing knows whose fight this is (WingFight.engages). An NPC's gun, a
   * slug (massdriver.js) and an NPC's missile pass it. A defence platform
   * (milsats.js) and a blast have no ship behind them and pass nothing,
   * and such a hit leaves the last mark as it was. `star` is there
   * because a patrol's id is only its own within one system
   * (generate.js numbers them 'n' + id++ per star), so a mark carried
   * over a jump could name a ship that never touched you. Not saved: a
   * loaded game starts with no fight. A jump and Save.blank clear it. */
  function damagePlayer(G, dmg, hooks, delivery, from, by) {
    var s = G.ship;
    var byId = by && typeof by === 'object' ? by.id : by;
    if (byId !== undefined && byId !== null) G.hitBy = { id: byId, star: G.here && G.here.id, t: G.t };
    s.lastHitAt = (typeof performance !== 'undefined' ? performance.now() : 0);
    /* The shield pips (systems.js): with the field up, a hit lands as
     * 1/1.28 of itself at four pips. Before the split, so what gets
     * through to the hull is spared too. */
    if (global.ShipSystems) dmg = dmg / global.ShipSystems.shieldProtect(s);
    var split = splitDamage(s.shield ? s.shieldHp : 0, dmg, delivery);
    if (s.shield) s.shieldHp -= split.shield;
    markImpact(s, from, split, G.t);
    dmg = split.hull;
    if (dmg > 0) {
      s.hullHp -= dmg;
      if (hooks && hooks.sound) hooks.sound('hit');
      /* Something has just come through the hull. What that does inside the
       * cockpit is the cockpit's business, not combat's — this only says
       * how hard it was hit and lets the ship you are sitting in react. */
      if (hooks && hooks.hullHit) hooks.hullHit(dmg);
      /* AND IT MAY HAVE TAKEN SOMETHING WITH IT (systems.js). A hit that
       * comes through the hull can knock out a system, the life support
       * among them — which is a leak, which is the emergency that excuses
       * an unannounced arrival (arriveAtPort). */
      if (global.ShipSystems) {
        var sysHit = global.ShipSystems.hullDamage(s, dmg);
        if (sysHit && hooks && hooks.say) {
          hooks.say(sysHit.name.toUpperCase() + ' HIT — ' + Math.round(sysHit.to * 100) + '%' +
                    (sysHit.id === 'lifesupport' && global.ShipSystems.emergency(s)
                      ? '  ·  LIFE SUPPORT FAILING — any port open to you will take you in' : '') +
                    /* And which room it is in (faults.js, 2026-12-30): the
                     * game knows the deck, so the game is asked. */
                    (hooks.faultWhere ? hooks.faultWhere(sysHit) : ''), 6);
        }
        if (sysHit && hooks && hooks.systemHit) hooks.systemHit(sysHit);
      }
      /* AND THE PEOPLE IN THE BACK FELT THAT. Recorded the moment it
       * happens rather than worked out at the far end, because by the time
       * anybody is paying the hull has been repaired and there is nothing
       * left to read off it. One line here is the whole of "passengers
       * react to being shot at" — the contract carries the mark, and
       * Missions.passageCut turns it into a number at the door. */
      if ((s.passengers || 0) > 0 && global.Missions &&
          global.Missions.passengersUnderFire &&
          global.Missions.passengersUnderFire(G) && hooks && hooks.say) {
        hooks.say('Your passengers are screaming.', 5);
      }
      if (s.hullHp <= 25 && !G.hullWarned) {
        G.hullWarned = true;
        if (hooks && hooks.say) hooks.say('HULL CRITICAL — ' + Math.max(0, Math.round(s.hullHp)) + ' points left', 5);
      }
      if (s.hullHp <= 0 && hooks && hooks.destroyed) hooks.destroyed();
    } else if (hooks && hooks.sound) {
      hooks.sound('shieldHit');
    }
  }

  /* ---- heat sinks --------------------------------------------------------
   * The plumbing, ready for weapon heat to arrive in the fire-group work.
   * Anything that puts heat into the hull should call addHeat() rather than
   * touching ship.heat, so a live sink gets its share automatically and
   * nothing has to know sinks exist.
   *
   * Deliberately NOT special-cased against re-entry: heat is heat and
   * updateHeating does not distinguish sources, so a sink will happily soak
   * atmospheric flux too. It just is not much help — entry flux runs to
   * thousands of units a second, so 65% of it fills a 220-unit block almost
   * at once. The same item is decisive in a gunfight and nearly nothing on
   * the way down, because of the numbers rather than because of a rule. */
  function sinkRackSize(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      if (list[i].item.kind === 'sinkrack') return list[i].item.rack;
    }
    return 0;
  }

  function armSink(G, t, hooks) {
    var s = G.ship;
    if (!sinkRackSize(s)) {
      if (hooks && hooks.say) hooks.say('No heat sink launcher fitted', 3);
      return false;
    }
    if (!(s.sinks > 0)) {
      if (hooks && hooks.say) hooks.say('Sink rack empty', 3);
      return false;
    }
    /* It is thrown overboard at the end, and there is no overboard at a
     * berth. Said before the charge is spent, as the decoy's is. */
    if (s.docked || s.landed) {
      if (hooks && hooks.say) hooks.say('Not from a berth or the ground', 3);
      return false;
    }
    if (G.sink && G.sink.live) {
      if (hooks && hooks.say) hooks.say('A sink is already live', 2);
      return false;
    }
    if (t < (G.sinkCoolUntil || 0)) {
      if (hooks && hooks.say) {
        hooks.say('Launcher cycling — ' +
                  Math.ceil((G.sinkCoolUntil - t)) + ' s', 3);
      }
      return false;
    }
    s.sinks--;
    /* The bank: stored heat straight out of the hull, on the spot. This is
     * the half that makes a sink feel like relief rather than merely a
     * slower climb. */
    var banked = Math.min(SINK.bank, s.heat || 0);
    s.heat = Math.max(0, (s.heat || 0) - banked);
    G.sink = { live: true, held: banked, until: t + SINK.duration };
    if (hooks && hooks.say) hooks.say('HEAT SINK LIVE', 3);
    if (hooks && hooks.sound) hooks.sound('click');
    return true;
  }

  /* Route heat through the sink. Returns what actually reaches the hull. */
  function addHeat(G, units) {
    if (!(units > 0)) return 0;
    var sk = G.sink;
    if (!sk || !sk.live) { G.ship.heat = (G.ship.heat || 0) + units; return units; }
    var room = Math.max(0, SINK.capacity - sk.held);
    var taken = Math.min(room, units * SINK.fraction);
    sk.held += taken;
    var through = units - taken;
    G.ship.heat = (G.ship.heat || 0) + through;
    return through;
  }

  function updateSink(G, t, hooks, sys) {
    var sk = G.sink;
    if (!sk || !sk.live) return;
    if (t < sk.until && sk.held < SINK.capacity) return;
    /* Ejected: a white-hot block with your heat in it, thrown overboard.
     * It is a scanner return that says precisely where you were and when,
     * and it cools over a minute or two — which is about how long a patrol
     * answering a distress call takes to arrive. Same doctrine as the
     * marked waste canister: evidence outlives the act.
     *
     * IT IS NOW AN OBJECT. This used to say "the physical object is the
     * debris system's job" and record the ejection for a phase that had not
     * been built; Phase 4 built it, and `Sim.spawnSink` puts a real tumbling
     * block in `sys.canisters` on the shard path. The record stays — it is
     * three numbers, it is what a future customs officer or investigator
     * would read, and it survives the shard's own 150-second life. */
    sk.live = false;
    G.sinkCoolUntil = t + SINK.cooldown;
    (G.sinkEjections = G.sinkEjections || []).push({
      pos: V.clone(G.ship.pos), vel: V.clone(G.ship.vel),
      heat: sk.held, at: t
    });
    if (sys && global.Sim && global.Sim.spawnSink) {
      global.Sim.spawnSink(sys, G.ship, sk.held, t);
    }
    if (hooks && hooks.say) {
      hooks.say('Sink ejected — ' + Math.round(sk.held) + ' units overboard', 4);
    }
    if (hooks && hooks.sound) hooks.sound('click');
    G.sink = null;
  }

  /* ---- the law ----------------------------------------------------------
   * crime() is called at the moment of the act. If a third party is close
   * enough to the SCENE to hear the victim shouting, the report is
   * immediate. Otherwise the victim starts a transmission timer; update()
   * files the report when it expires, and killNpc cancels it. */
  /* A BLAST (mining.js, the rock torpedo): everything inside `radius` of
   * `pos` takes damage falling linearly to nothing at the edge. NPCs go
   * through damageNpc, so the law sees it exactly as it sees a shot; the
   * pilot takes hull, heat, and a shove away from the flash. */
  function blastAt(sys, G, t, pos, radius, dmg, hooks) {
    var Sim = global.Sim, hit = 0;
    var ships = Sim.shipsAll(sys, t);
    for (var i = 0; i < ships.length; i++) {
      var sh = ships[i];
      if (sh.route && sh.route.suppressed) continue;
      var d = V.dist(sh.pos, pos);
      if (d >= radius) continue;
      var spec = sh.spec || liftTrader(sys, sh, t);
      if (spec) { damageNpc(sys, G, spec, dmg * (1 - d / radius), t, hooks, null, pos); hit++; }
    }
    var s = G.ship;
    if (s && !s.docked && !s.landed) {
      var dp = V.dist(s.pos, pos);
      if (dp < radius) {
        var k = 1 - dp / radius;
        damagePlayer(G, dmg * k, hooks, null, pos);
        addHeat(G, 60 * k);
        var away = dp > 1e-9 ? V.scale(V.sub(s.pos, pos), 1 / dp) : s.fwd;
        s.vel = V.addScaled(s.vel, away, 0.008 * k);
        if (hooks && hooks.say) hooks.say('CAUGHT IN THE BLAST - ' + Math.round(dmg * k) + ' hull', 5);
      }
    }
    return hit;
  }

  /* ---- shots on a station's plating (scars.js, 2026-11-20) --------------
   * A port down the gun's line. The cheap sphere test (its radius) first;
   * then, when the renderer has registered one (main.js), the exact test
   * against the hull the station is drawn with - a wheel is mostly empty
   * space, and a shot through the spokes goes on through. Headless, the
   * sphere is the answer. Returns { port, dist, point, local } or null. */
  var api = {};
  function portOnRay(sys, G, t, origin, dir, range) {
    var Sim = global.Sim, best = null;
    var ports = (sys && sys.ports) || [];
    for (var i = 0; i < ports.length; i++) {
      var b = ports[i];
      if (b.seaPlatform) continue;
      var R = b.radius || 1, P = Sim.bodyPosition(b, sys, t);
      var oc = V.sub(P, origin), tc = V.dot(oc, dir);
      if (tc < -R || tc - R > range) continue;
      var d2 = V.dot(oc, oc) - tc * tc;
      if (d2 > R * R) continue;
      var h;
      if (api.portHitTest) {
        h = api.portHitTest(b, origin, dir, range);
        if (!h) continue;
      } else {
        var dist = tc - Math.sqrt(R * R - d2);
        if (dist < 0 || dist > range) continue;
        var pt = V.addScaled(origin, dir, dist);
        h = { dist: dist, point: pt, local: { n: V.norm(V.sub(pt, P)) } };
      }
      if (h.dist <= range && (!best || h.dist < best.dist)) { h.port = b; best = h; }
    }
    return best;
  }
  /* What a port's plating can take, as a hull, for the scar's share. A
   * station does not die of a beam; it heats, opens, and logs you. */
  var STATION_HULL = 1500;
  var STATION_FIRE_EVERY = 600;     // s - one report per port per ten minutes of fire
  function stationStruck(sys, G, t, h, dmg, hooks) {
    var b = h.port;
    if (global.Scars && dmg > 0) {
      global.Scars.add(b, null, null, dmg / STATION_HULL, t, String(b.id),
                       { p: h.local && h.local.p, n: h.local && h.local.n });
    }
    if (b.playerStation) return;
    G.portFire = G.portFire || {};
    if (typeof G.portFire[b.id] === 'number' && t - G.portFire[b.id] < STATION_FIRE_EVERY) return;
    G.portFire[b.id] = t;
    var fac = b.faction || 'civil';
    if (G.ship && G.ship.silent) {
      if (hooks && hooks.say) hooks.say(b.name + ' is taking fire - it logs a ship with no transponder', 6);
      return;
    }
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + BOUNTY.assault;
    if (global.Missions && global.Missions.bumpStanding) global.Missions.bumpStanding(G, fac, -6);
    if (hooks && hooks.say) hooks.say('FIRING ON ' + b.name.toUpperCase() + ' - logged, bounty +' + BOUNTY.assault + ' cr', 6);
    if (hooks && hooks.sound) hooks.sound('warn');
  }

  /* A station hit by a torpedo knows what happened and who: no witness
   * roll, no window to buy silence - the victim is the witness and it is
   * a station. A heavy bounty with its owners and their standing gone. */
  function reportSabotage(sys, G, t, port, hooks) {
    var fac = port.faction || 'civil';
    if (G.ship && G.ship.silent) {
      if (hooks && hooks.say) hooks.say('SABOTAGE - ' + port.name + ' logs the strike: no transponder, no ID on the hull', 8);
      if (hooks && hooks.sound) hooks.sound('warn');
      return;
    }
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + BOUNTY.sabotage;
    if (global.Missions) global.Missions.bumpStanding(G, fac, -40);
    if (hooks && hooks.say) {
      hooks.say('SABOTAGE - ' + port.name + ' logs the strike: bounty ' + BOUNTY.sabotage + ' cr', 8);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
  }

  function crime(sys, G, t, kind, victim, hooks, seenBy) {
    if (!victim || victim.kind === 'pirate') return;    // no law for outlaws
    /* Nor for a ship the law is already running down (aggression.js): a
     * smuggler bolting from a cutter is fair game to the cutter's side. */
    if (victim.fugitive && !victim.fugitive.dead) return;
    /* Nor for shooting back at a Syndicate runner who opened fire on you
     * first (aggression.js, 2026-11-01): that is self-defence, and the
     * law is the side that wants her. */
    if (victim.firedOnYouAt !== undefined && t - victim.firedOnYouAt < 1800) return;
    if (victim.reported === kind) return;               // one report per act
    var framing = /^frame/.test(kind);

    /* THE VICTIM REMEMBERS, whether or not anybody else saw it. The law
     * needs a witness; the captain whose hull you just holed does not —
     * they were there. Recorded before the witness test on purpose, so an
     * act nobody reported is still an act somebody will greet you about.
     * See captains.js. The public record counts each victim once per kind
     * of act, so a burst of fire is one assault on the books, not six. */
    if (global.Captains && !framing) {
      var ev = kind === 'demand' ? 'robbed'
             : (kind === 'assault') ? 'attacked'
             : (/^kill/.test(kind)) ? 'attacked' : null;
      if (ev) global.Captains.record(G, sys, victim, ev, t, { hull: G.ship && G.ship.bornId });
      victim._counted = victim._counted || {};
      if (!victim._counted[kind]) {
        victim._counted[kind] = true;
        global.Captains.bumpRecord(G, /^kill/.test(kind) ? 'kills' : 'piracy', 1,
                                   { sys: sys, ship: victim, t: t });
      }
    }

    var scene = victim.live ? victim.live.pos : G.ship.pos;
    /* A frame is never anonymous and never unwitnessed: the crew you are
     * framing has you on the end of their cable, transponder and all. */
    var anon = !framing && !!(G.ship && G.ship.silent);
    var witness = seenBy || witnessNear(sys, t, scene, victim, G);

    if (witness) {
      /* A witness used to file instantly. It now takes them a few seconds
       * to actually call it in, for one reason: without that gap there is
       * nowhere to stand between the act and the report, and buying
       * silence needs somewhere to stand. Eight seconds is long enough to
       * decide and short enough that doing nothing is indistinguishable
       * from the old behaviour.
       *
       * This is deliberately NOT stored on the witness. Traffic ships are
       * rebuilt from their rails every time t moves, so anything written
       * on one is gone by the next frame; it lives on G, which is also
       * what makes it survive a save. */
      if (G.pendingReport && !anon) G.pendingReport.anon = false;
      if (!G.pendingReport) {
        G.pendingReport = {
          anon: anon,
          kind: kind, fac: victim.faction || 'civil',
          at: t + WITNESS_CALL_DELAY,
          by: witness.name || 'a witness',
          /* A warship's log is not a thing anybody sells. See
           * capitalWatching for why this is the whole of the feature. */
          sealed: witness.kind === 'capital' || !!witness.sealed,
          victimName: victim.name || null
        };
        /* Quote the price in the warning itself. The window is eight
         * seconds; making the player press a second key to find out what
         * the first key would cost spends most of it on the interface. */
        if (hooks && hooks.say) {
          var q0 = hushQuote(sys, G, t);
          var offer = !q0 ? ''
            : !q0.possible && q0.sealed ? '  —  ' + q0.reason
            : q0.intimidate ? '  —  Shift+H to have a word (free; they will remember it)'
            : !q0.possible  ? '  —  ' + q0.reason
            : '  —  Shift+H: ' + Math.round(q0.price) + ' cr, ~' +
              Math.round(q0.stick * 100) + '% it holds';
          hooks.say('WITNESSED by ' + G.pendingReport.by + ' — transmitting in ' +
                    WITNESS_CALL_DELAY + 's' + offer, 7);
        }
        if (hooks && hooks.sound) hooks.sound('warn');
      } else if ((BOUNTY[kind] || 0) > (BOUNTY[G.pendingReport.kind] || 0)) {
        G.pendingReport.kind = kind;      // the charge escalates with the act
      }
      victim.reported = kind;
    } else if (victim.dead) {
      /* A dead victim starts no clock. The kill itself once restarted the
       * very distress call killNpc had just silenced — a corpse filing its
       * own murder report — which the test suite caught on the first run. */
    } else if (!victim.distressAt) {
      victim.distressAt = t + distressDelayFor(victim);
      victim.distressKind = kind;
      victim.distressAnon = anon;
    } else if (BOUNTY[kind] > BOUNTY[victim.distressKind || 'assault']) {
      victim.distressKind = kind;   // the charge escalates with the act
      if (!anon) victim.distressAnon = false;
    }
  }

  /* ---- what a capital ship is FOR ----------------------------------------
   * Astra: "there are ships for the capital class." They fly, and until now
   * that was all they did — a hull twice a cutter's size that never affected
   * anything, which is set dressing with a fuel bill.
   *
   * A capital does NOT chase. That was the design and it is the right one:
   * a third of a cutter's acceleration means it could never catch anybody,
   * and building a pursuit it always loses would make it look foolish
   * rather than dangerous. So what it does is POSITIONAL — it makes the
   * volume around it a different place to be.
   *
   * Two effects, both of them on the existing law rather than a new system:
   *
   *   IT SEES FURTHER. A warship keeps a watch, so the radius within which
   *   an act is witnessed is four times the ordinary one. Not because its
   *   sensors are magic — because somebody aboard is being paid to look,
   *   which is exactly the thing an ordinary trader on a schedule is not.
   *
   *   AND ITS WATCH IS NOT FOR SALE. The whole hush mechanic rests on the
   *   witness having something to lose and a reason to deal; a duty officer
   *   on a capital ship has neither, and the Syndicate's promise of
   *   consequences does not reach a warship's log. So a crime seen from a
   *   capital is SEALED: it cannot be paid off and it cannot be leaned on,
   *   whatever your standing.
   *
   * The consequence is the point: a system with a capital in it is not
   * uniformly harder, it has a place in it you do not do business. That is
   * geography, which is what this game does with everything else. */
  var CAPITAL_WATCH = WITNESS_RANGE * 4;
  var SHADOW_DISCOUNT = 0.55;      // of the going rate, under a flagship
  var SHADOW_STICK = 0.22;         // and this much likelier to stay bought

  /* ---- AND THE OTHER SIDE'S FLAGSHIP ------------------------------------
   * Astra: "anything you do for the military power in the region, also do
   * for Syndicate, since they're basically the alternative."
   *
   * The same object with the law reversed, which is a better description
   * of what the two powers are than any amount of prose about them. Inside
   * a naval capital's watch a crime cannot be bought off at any price;
   * inside a Syndicate flagship's shadow ANYTHING can — the corruption
   * floor that normally decides whether a bargain is even enforceable does
   * not apply, because the thing that enforces it is sitting right there.
   *
   * The two are not symmetric in precedence, and they should not be: where
   * both are present the warship wins. A flagship can buy a witness; it
   * cannot buy a naval log, and the fact that it is standing nearby does
   * not change what is written in one. */
  function capitalShadow(sys, t, scene) {
    var Sim = global.Sim;
    var patrols = (sys && sys.patrols) || [];
    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      if (sp.kind !== 'capital' || !sp.outlaw || sp.dead) continue;
      var st = sp.live || (Sim && Sim.patrolState ? Sim.patrolState(sp, sys, t) : null);
      var pos = st && st.pos;
      if (!pos) continue;
      if (V.dist(pos, scene) < CAPITAL_WATCH) return sp;
    }
    return null;
  }

  function capitalWatching(sys, t, scene, victim) {
    var Sim = global.Sim;
    var patrols = (sys && sys.patrols) || [];
    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      if (sp.kind !== 'capital' || sp.dead) continue;
      /* A Syndicate flagship keeps no log anybody will read. */
      if (sp.outlaw) continue;
      if (victim && (sp === victim || sp.id === victim.id)) continue;
      var st = sp.live || (Sim && Sim.patrolState ? Sim.patrolState(sp, sys, t) : null);
      var pos = st && st.pos;
      if (!pos) continue;
      if (V.dist(pos, scene) < CAPITAL_WATCH) return sp;
    }
    return null;
  }

  function witnessNear(sys, t, scene, victim, G) {
    var Sim = global.Sim;
    /* THE WARSHIP FIRST, and not merely as one candidate among many: if a
     * capital is inside its watch radius it IS the witness, because which
     * witness it is decides whether the report can be bought. */
    var cap = capitalWatching(sys, t, scene, victim);
    if (cap) return cap;
    var ships = Sim.shipsAll(sys, t);
    for (var i = 0; i < ships.length; i++) {
      var s = ships[i];
      if (victim && (s.id === victim.id || (s.spec && s.spec === victim))) continue;
      if (s.kind === 'pirate') continue;                // pirates don't call the police
      /* Nor do your own ships (2026-12-23). A ship on your wing is in this
       * list like any other, and far from everything she was the ONLY
       * candidate: dumping 5 AU out read "ILLEGAL DUMPING reported by
       * Kestrel", and a crime offered to buy your own ship's silence. Kind
       * 'fleet' is hers and that of a ship of yours flying a port order.
       * And the pod of a ship of yours that was lost (2026-12-28,
       * shippod.js, kind 'pod'): it too is in this list, and it too would
       * be the only candidate out where ships are lost, your crimes
       * "reported by Kestrel pod". Your own people in a boat do not turn
       * you in. */
      if (s.kind === 'fleet' || s.kind === 'pod') continue;
      if (V.dist(s.pos, scene) < WITNESS_RANGE) return s;
    }
    for (var j = 0; j < sys.bodies.length; j++) {
      var b = sys.bodies[j];
      /* An FTL link buoy is a station-kind body with nobody aboard
       * (2026-12-29, stage 1 of the link buoy). Left in this walk it was a
       * new witness wherever it was the nearest station-kind thing to a
       * crime: over the worlds where it is the only thing in orbit, a crime
       * nobody saw the day before would have been reported by a mast. It
       * witnesses nothing in stage 1. */
      if (b.kind !== 'station' || b.buoy) continue;
      if (V.dist(Sim.bodyPosition(b, sys, t), scene) < WITNESS_RANGE) return b;
    }
    return null;
  }

  /* ---- buying silence ----------------------------------------------------
   * The witness system has always had a gap in it and never used it: a
   * victim who is not killed does not report instantly, it sets
   * `distressAt` and squawks a few seconds later. That gap is a window,
   * and this is what you do with it.
   *
   * WHY IT IS ENFORCEABLE, which is the whole question. Handing a stranger
   * money to keep quiet is not a mechanic, it is a donation — nothing stops
   * them taking it and transmitting anyway. What makes it a bargain is the
   * syndicate standing behind it: if you go down, the people who take your
   * money have a problem, and they know it. So the odds of a payment
   * STICKING are set by how corrupt the system is (is this a place where
   * that arrangement is normal and understood?) and by your standing with
   * the pirates (is the threat behind it credible when it is YOU making
   * it?). In a clean system nobody takes the money at all, because there is
   * nothing to enforce it with.
   *
   * THE PRICE is quoted the way everything else in this game is quoted:
   * as cargo. A witness prices their silence at the local going rate for
   * so many tonnes of risk. The rate is sampled from the nearest ten
   * traders and stations to the scene — whichever are nearer, mixed — so a
   * murder in front of a wealthy highport costs a great deal more to bury
   * than the same murder out by a mining head, and the number moves as the
   * neighbourhood does. The tonnage is what you did.
   *
   * THE DISCOUNT starts at standing 10, which is not an arbitrary number:
   * 10 is exactly where Missions.standingLabel stops saying `neutral` and
   * starts saying `warm`. The Syndicate gives you a rate the moment it
   * considers you a friend, and not one point sooner. Each point past that
   * takes another 2% off, compounding, down to a floor of 0.15.
   *
   * AND ABOVE 70 YOU STOP PAYING, which is a different mechanic wearing the
   * same coat. You are not buying anything at that point — the price does
   * not fall to zero, the transaction stops being a purchase. Somebody who
   * is known to be that far inside the Syndicate does not have to open with
   * a number: they walk over and start a conversation, and the witness
   * works out the rest on their own. It is more reliable than money for the
   * obvious reason, and it is not free, because it costs you standing with
   * the faction whose trader you just leaned on. Paying leaves a witness
   * bought; intimidating leaves one who remembers you. */
  var HUSH_FROM_STANDING = 10;    // where `warm` begins — see Missions.standingLabel
  var HUSH_PER_POINT = 0.98;      // each point past it, compounding
  var HUSH_FLOOR = 0.15;          // and never below this share of the rate
  var HUSH_MIN_CORRUPTION = 25;   // below this, nobody here will take it
  var INTIMIDATE_STANDING = SYNDICATE_TRUST;  // same fact about you as the arms locker
  var INTIMIDATE_STICK = 0.25;    // fear is better at this than money is
  var INTIMIDATE_STANDING_COST = 1;  // ...with the faction whose trader it was
  var HUSH_SAMPLE = 10;           // nearest N traders and stations
  var WITNESS_CALL_DELAY = 8;     // s — a witness has to actually call it in

  /* An ordinary neighbourhood, in credits per tonne. MEASURED, not chosen:
   * across 40 systems of seed `kawartha`, 501 port price lists and 1802
   * route manifests give a combined median of 268 and a mean of 376. 380
   * is the mean rounded, so a typical place quotes a multiplier near 1 and
   * the clamp below is doing nothing most of the time. */
  var TRADE_REFERENCE = 380;
  var TRADE_MIN = 0.35, TRADE_MAX = 2.6;

  /* How many tonnes of risk each act is. These are the prices of silence,
   * not of guilt: they track what the witness is taking on by keeping
   * quiet, which is why killing a rescue tender — the one hull whose only
   * defence is that everyone agrees not to — is the most expensive thing
   * on the list by a distance. */
  var RISK_TONNES = { demand: 1.6, assault: 1.2, kill: 9, killPolice: 18,
                      killNavy: 34, killLiner: 26, killTender: 40, smuggling: 2 };

  /* The going rate around a point in space. Ships and stations both count
   * and are ranked together by distance, because "this part of the system"
   * is a place, not a category — a convoy of ore barges IS the character of
   * the neighbourhood it is crossing.
   *
   * Distances are collected for everything and the price lists are only
   * built for the ten that survive the sort, so the cost of this is ten
   * price lists however many ports the system has. */
  function localTradeRate(sys, G, t, scene) {
    var Sim = global.Sim, Eco = global.Economy;
    if (!Sim || !Eco) return TRADE_REFERENCE;
    var cand = [], i;

    var ships = Sim.shipsAll(sys, t);
    for (i = 0; i < ships.length; i++) {
      var sh = ships[i];
      if (!sh.pos || !sh.manifest || !sh.manifest.length) continue;
      cand.push({ d: V.dist(sh.pos, scene), ship: sh });
    }
    for (i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'station' || !b.market) continue;
      cand.push({ d: V.dist(Sim.bodyPosition(b, sys, t), scene), port: b });
    }
    cand.sort(function (a, c) { return a.d - c.d; });

    var vals = [];
    for (i = 0; i < cand.length && vals.length < HUSH_SAMPLE; i++) {
      var v = cand[i].port ? portRate(cand[i].port, t) : cargoRate(cand[i].ship);
      if (v > 0) vals.push(v);
    }
    if (!vals.length) return TRADE_REFERENCE;
    var sum = 0;
    for (i = 0; i < vals.length; i++) sum += vals[i];
    return sum / vals.length;
  }

  function portRate(port, t) {
    var Eco = global.Economy;
    var list = Eco.priceList(port, t), sum = 0, n = 0;
    for (var i = 0; i < list.length; i++) {
      /* Waste is the one commodity with a negative price. It is a disposal
       * fee, not a trade, and averaging it in would make a reprocessing
       * plant look like a poor neighbourhood when it is simply a grim one. */
      if (list[i].mid > 0) { sum += list[i].mid; n++; }
    }
    return n ? sum / n : 0;
  }

  function cargoRate(sh) {
    var Eco = global.Economy, q = 0, v = 0;
    for (var i = 0; i < sh.manifest.length; i++) {
      var e = sh.manifest[i];
      /* Route manifests say `qty`, a pirate's improvised hold says
       * `tonnes`. Both are tonnes. */
      var n = e.qty || e.tonnes || 0;
      var com = Eco.BY_ID[e.cid];
      if (!com || !n) continue;
      q += n; v += n * Math.abs(com.base);
    }
    return q > 0 ? v / q : 0;
  }

  /* What is about to be transmitted, if anything, and what it would cost to
   * stop it. Returns null when there is nothing pending — the caller uses
   * that to decide whether to offer the option at all. */
  function hushQuote(sys, G, t) {
    var target = null;
    if (G.pendingReport && t < G.pendingReport.at) {
      target = { pending: G.pendingReport, kind: G.pendingReport.kind,
                 who: G.pendingReport.by, at: G.pendingReport.at };
    } else {
      var patrols = sys.patrols || [];
      for (var i = 0; i < patrols.length; i++) {
        var sp = patrols[i];
        if (!sp.distressAt || t >= sp.distressAt) continue;
        if (!target || sp.distressAt < target.at) {
          target = { victim: sp, kind: sp.distressKind || 'assault',
                     who: sp.name || 'the victim', at: sp.distressAt };
        }
      }
    }
    if (!target) return null;

    var corrupt = systemCorruption(G, sys);
    var standing = (G.standing || {}).outlaw || 0;
    var scene = (target.victim && target.victim.live && target.victim.live.pos) ||
                (G.ship && G.ship.pos);
    if (!scene) return null;

    var rate = localTradeRate(sys, G, t, scene);
    var level = Math.max(TRADE_MIN, Math.min(TRADE_MAX, rate / TRADE_REFERENCE));
    var tonnes = RISK_TONNES[target.kind] || 2;

    var mult = 1;
    if (standing > HUSH_FROM_STANDING) {
      mult = Math.max(HUSH_FLOOR,
                      Math.pow(HUSH_PER_POINT, standing - HUSH_FROM_STANDING));
    }
    target.intimidate = standing >= INTIMIDATE_STANDING;

    target.rate = Math.round(rate);
    target.level = level;
    target.tonnes = tonnes;
    target.standing = standing;
    target.discount = mult;
    target.corruption = corrupt;
    /* And what was taken: silence about a fortune costs more than silence
     * about a pointed gun (HUSH_LOOT_SHARE). */
    target.loot = (target.pending ? target.pending.loot : target.victim ? target.victim.lootUnreported : 0) || 0;
    target.price = target.intimidate
      ? 0
      : Math.max(50, Math.round(TRADE_REFERENCE * level * tonnes * mult + target.loot * HUSH_LOOT_SHARE * mult));
    /* Whether it stays bought. Corruption is the larger term because it is
     * the institutional fact — an arrangement everyone here understands —
     * and standing is the personal one on top of it. Neither alone gets you
     * near certainty, and nothing gets you to it. */
    target.stick = Math.max(0, Math.min(0.95,
                     0.35 + corrupt / 180 + Math.max(0, standing) / 220));
    if (target.intimidate) {
      target.stick = Math.min(0.97, target.stick + INTIMIDATE_STICK);
    }
    /* The corruption floor is about whether a BARGAIN can be enforced, and
     * a threat is not a bargain. Somebody the Syndicate vouches for that
     * heavily is frightening in an anarchy too — arguably more so, since
     * there is nobody to complain to. */
    target.possible = target.intimidate || corrupt >= HUSH_MIN_CORRUPTION;
    target.reason = target.possible ? null
      : 'nobody here will take it — too little corruption to enforce a bargain';
    /* AND A WARSHIP'S WATCH IS NOT FOR SALE, whoever you are. This is
     * deliberately the LAST word rather than one term among several: the
     * intimidation path bypasses the corruption floor on the argument that
     * a threat is not a bargain, and that argument stops at a hull with a
     * flag on it. There is no standing that makes a duty officer on a
     * capital ship your problem to solve. */
    /* IN THE FLAGSHIP'S SHADOW, EVERYTHING IS FOR SALE. The corruption
     * floor is a question about whether a bargain can be ENFORCED, and a
     * Syndicate capital standing over the scene is the answer to it — so
     * the floor lifts, the price comes down because the seller is
     * negotiating with somebody else's gun behind them, and the odds of it
     * staying bought go up for the same reason.
     *
     * Applied BEFORE the warship clause below, deliberately: a flagship can
     * buy a witness and it cannot buy a naval log, and standing nearby does
     * not change what is written in one. */
    if (!target.intimidate && capitalShadow(sys, t, scene)) {
      target.shadowed = true;
      target.possible = true;
      target.reason = null;
      target.price = Math.max(50, Math.round(target.price * SHADOW_DISCOUNT));
      target.stick = Math.min(0.97, target.stick + SHADOW_STICK);
    }

    if (target.pending && target.pending.sealed) {
      target.sealed = true;
      target.shadowed = false;
      target.intimidate = false;
      target.possible = false;
      target.price = 0;
      target.stick = 0;
      target.reason = 'a warship saw it — that log is not for sale';
    }
    return target;
  }

  /* Pay. Deterministic: the roll is hashed off the ACT, so reloading and
   * paying again buys you the same answer. Buying silence is a decision,
   * not a slot machine you can pull twice. */
  function hushWitness(sys, G, t, hooks) {
    var q = hushQuote(sys, G, t);
    if (!q) { if (hooks && hooks.say) hooks.say('Nobody is transmitting.', 3); return null; }
    if (!q.possible) { if (hooks && hooks.say) hooks.say(q.reason, 5); return null; }
    if (G.ship.credits < q.price) {
      if (hooks && hooks.say) {
        hooks.say('They want ' + Math.round(q.price) + ' cr and you have ' +
                  Math.round(G.ship.credits) + '.', 5);
      }
      return null;
    }

    if (q.price > 0) G.ship.credits -= q.price;
    if (q.intimidate) {
      /* Leaning on somebody is noticed by the flag they fly under, even
       * when it works. */
      var vf = q.pending ? q.pending.fac : (q.victim && q.victim.faction);
      if (vf && vf !== 'outlaw' && global.Missions) {
        global.Missions.bumpStanding(G, vf, -INTIMIDATE_STANDING_COST);
      }
    }
    var h = RNG.hashString('hush|' + ((sys && sys.seed) || '?') + '|' + q.kind + '|' +
                           Math.floor(q.at) + '|' + (q.who || '?'));
    var roll = (h % 10000) / 10000;

    if (roll < q.stick) {
      if (q.pending) G.pendingReport = null;
      if (q.victim) { q.victim.distressAt = null; q.victim.distressKind = null; }
      /* Only a PAID witness corrupts the place. Intimidation is fear, not
       * an institutional arrangement, and costs the player nothing to set
       * up — see the section comment above `bumpCorruption`. */
      if (!q.intimidate) bumpCorruption(G, CORRUPTION_BUMP_HUSH);
      jot(G, 'crime', q.intimidate ? 'Leaned on ' + q.who + ' to keep quiet. It worked.'
                                   : 'Paid ' + q.who + ' ' + Math.round(q.price) + ' cr to keep quiet');
      if (hooks && hooks.say) {
        hooks.say(q.intimidate
          ? 'You had a word with ' + q.who + '. Nothing was transmitted.'
          : 'Paid ' + Math.round(q.price) + ' cr. ' + q.who + ' never saw a thing.', 6);
      }
      if (hooks && hooks.sound) hooks.sound('click');
      return { paid: q.price, stuck: true };
    }

    /* Took the money and talked. Exactly the risk the pirates are supposed
     * to be insuring against, which is why standing raises `stick` — and
     * why it never raises it to 1. */
    var lootQ = q.pending ? q.pending.loot : q.victim ? q.victim.lootUnreported : 0;
    if (q.pending) { G.pendingReport = null; }
    if (q.victim) { q.victim.distressAt = null; q.victim.distressKind = null; q.victim.lootUnreported = 0; }
    report(G, q.kind, { faction: q.pending ? q.pending.fac : (q.victim.faction || 'civil') },
           hooks, 'paid off and reported anyway', lootQ, q.pending ? q.pending.anon : q.victim.distressAnon);
    if (hooks && hooks.say) {
      hooks.say(q.intimidate
        ? q.who + ' called it in anyway. Somebody is braver than they look.'
        : 'You are out ' + Math.round(q.price) + ' cr and they transmitted anyway.', 7);
    }
    return { paid: q.price, stuck: false };
  }

  /* WHAT YOU TOOK GOES ON THE CHARGE. The act was filed (crime) before the
   * taking, so the take is added to whichever report is still to come: a
   * witness's, or the victim's own distress call. If both have already
   * gone out — a second hold-up of a ship that has already called it in —
   * she calls again with the new figure, and it is added now. */
  function chargeLoot(G, sys, t, spec, loot, hooks) {
    if (!(loot > 0) || !spec || spec.kind === 'pirate') return;
    if (G.pendingReport && t < G.pendingReport.at) {
      G.pendingReport.loot = (G.pendingReport.loot || 0) + loot;
    } else if (spec.distressAt) {
      spec.lootUnreported = (spec.lootUnreported || 0) + loot;
    } else if (spec.reported && !spec.dead) {
      var fac = spec.faction || 'civil', extra = lootBounty(loot);
      G.wanted = G.wanted || {};
      G.wanted[fac] = (G.wanted[fac] || 0) + extra;
      jot(G, 'crime', TheName({ name: spec.name || 'victim' }) + ' reported ' + Math.round(loot) + ' cr more taken. Bounty with ' +
          facName(G, fac) + ' now ' + Math.round(G.wanted[fac]) + ' cr');
      if (hooks && hooks.say) {
        hooks.say('CRIME REPORTED (' + (spec.name || 'the victim') + ' again) — ' + Math.round(loot) +
                  ' cr taken, +' + extra + ' on the charge — bounty now ' + Math.round(G.wanted[fac]) + ' cr', 6);
      }
    }
  }

  /* The captain's log on the F5 NOTES tab (journal.js), when it is loaded.
   * Required directly under node, where the tests may not have loaded it. */
  function jot(G, kind, text) {
    var J = global.Journal;
    if (!J && typeof require !== 'undefined') { try { J = require('./journal.js'); } catch (e) { J = null; } }
    if (J && G) J.add(G, kind, text);
  }
  function facName(G, fac) {
    var f = G && G.galaxy && G.galaxy.factionById && G.galaxy.factionById[fac];
    return (f && f.name) || (fac === 'civil' || !fac ? 'the local law' : fac);
  }

  /* `loot`: what was taken in the act, credits or cargo at base price;
   * it is charged on top of the act's own rate (lootBounty, above). */
  function report(G, kind, victim, hooks, how, loot, anon) {
    var fac = victim.faction || 'civil';
    /* An unidentified hull: the act is on the record, and nobody's name
     * is on it (the shroud suite). */
    if (anon) {
      if (hooks && hooks.say) hooks.say('CRIME REPORTED (' + how + ') - unidentified hull, no ID to put a bounty on', 6);
      return;
    }
    G.wanted = G.wanted || {};
    var extra = lootBounty(loot);
    G.wanted[fac] = (G.wanted[fac] || 0) + (BOUNTY[kind] || 300) + extra;
    /* A serious frame, reported, is the one act in the game that marks you
     * (Phase 18). On the report, not the act: a crew that was bought or
     * leaned on never files, and nothing marks you. */
    if (kind === 'frameSerious') markPirate(G, fac, G.t || 0, hooks);
    /* A loud act, reported: the navy's ledger (hunters.js), which is not
     * the bounty and cannot be paid off. */
    if (global.Hunters && global.Hunters.onReport) global.Hunters.onReport(G, kind, fac, G.t || 0, hooks);
    /* A wrong against the Syndicate's own reaches the Syndicate, whatever
     * flag the record says (hunters.js, the grudge: slice 5). */
    if (global.Hunters && global.Hunters.onWrong) global.Hunters.onWrong(G, kind, victim, G.t || 0, hooks);
    jot(G, 'crime', 'Reported for ' + kind + (victim.name ? ' against the ' + victim.name : '') +
        ' (' + how + ')' + (extra ? ', ' + Math.round(loot) + ' cr taken' : '') +
        '. Bounty with ' + facName(G, fac) + ' now ' + Math.round(G.wanted[fac]) + ' cr');
    if (hooks && hooks.say) {
      hooks.say('CRIME REPORTED (' + how + ')' +
                (extra ? ' — ' + Math.round(loot) + ' cr taken, +' + extra + ' on the charge' : '') +
                ' — bounty now ' + Math.round(G.wanted[fac]) + ' cr', 6);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
  }

  /* ---- THE PIRATE MARK, AND FRAMING A TUG (Phase 18, 2026-10-31) ---------
   * Astra chose: build the framing too (the mark needs something to put it
   * on you), as PLAN.md Phase 18 has it.
   *
   * FRAMING. A tug's hold is open to you while it has you on the cable, so
   * you can leave something in it. The tug's crew is a witness by
   * definition (they are watching the hull on the end of their cable, and
   * they know its transponder), so the act goes through crime() with them
   * as the witness, and the ordinary eight-second window to buy or lean on
   * them applies. A Navy tender's log is sealed, as a capital's is.
   * Narcotics are a 'frame'; restricted arms or milfuel (severity 2+) are
   * a 'frameSerious'. If nobody files, the tug carries it in and is the
   * one boarded at the far end (towDelivered).
   *
   * THE MARK is not a new number. It is a FLOOR: standing with the faction
   * whose crew filed is set to -100 and pinned there. bumpStanding computes
   * a rise and does not apply it (missions.js), and the readout says
   * MARKED, not HOSTILE, so a locked reputation is not mistaken for a bad
   * one. Everything else is machinery that already reads standing.
   *
   * THE ROAD BACK. A dead pirate reports itself, so a pirate kill counts
   * from anywhere, unwitnessed. Twelve lift a mark; standing resumes at
   * -40. Every faction holding a mark on you is credited at once (an open
   * channel claim, not a favour for one government), and each pirate
   * counts once, keyed on its id, so a wing cannot be farmed. If the
   * chapter plays too short, raise MARK_KILLS: one number, right lever. */
  var MARK_FLOOR = -100;
  var MARK_KILLS = 12;
  var MARK_RELEASE = -40;
  var FRAME_SERIOUS_SEV = 2;

  function isMarked(G, fac) { return !!(G && G.marks && fac && G.marks[fac]); }
  function markOf(G, fac) { return isMarked(G, fac) ? G.marks[fac] : null; }

  function markPirate(G, fac, t, hooks) {
    if (!fac || fac === 'civil') return false;
    G.marks = G.marks || {};
    if (G.marks[fac]) return false;
    G.marks[fac] = { at: t || 0, kills: 0 };
    G.standing = G.standing || {};
    G.standing[fac] = MARK_FLOOR;
    jot(G, 'crime', 'MARKED as a pirate by ' + facName(G, fac) + '. Standing pinned at ' + MARK_FLOOR +
        ' until ' + MARK_KILLS + ' pirates are dead by your hand');
    if (hooks && hooks.say) {
      hooks.say('MARKED - ' + facName(G, fac) + ' names you a pirate. Their ports are shut and their patrols will shoot. ' +
                MARK_KILLS + ' pirate kills, anywhere, lift it.', 10);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return true;
  }

  /* A pirate died by your hand (killNpc). Once per pirate; every mark at once. */
  function creditPirateKill(G, spec, t, hooks) {
    if (!G || !G.marks || !spec) return 0;
    var facs = Object.keys(G.marks);
    if (!facs.length) return 0;
    var id = spec.id || spec.bornId || spec.name;
    if (!id) return 0;
    G.markCredited = G.markCredited || {};
    if (G.markCredited[id]) return 0;
    G.markCredited[id] = t || 0;
    var lifted = [], left = 0;
    facs.forEach(function (fac) {
      var m = G.marks[fac];
      m.kills = (m.kills || 0) + 1;
      if (m.kills >= MARK_KILLS) {
        delete G.marks[fac];
        G.standing = G.standing || {};
        G.standing[fac] = MARK_RELEASE;
        lifted.push(facName(G, fac));
        jot(G, 'law', 'The mark is lifted by ' + facName(G, fac) + '. Standing ' + MARK_RELEASE);
      } else left = Math.max(left, MARK_KILLS - m.kills);
    });
    if (hooks && hooks.say) {
      if (lifted.length) hooks.say('MARK LIFTED - ' + lifted.join(', ') + ' will deal with you again. Standing ' + MARK_RELEASE, 9);
      if (left) hooks.say('Pirate kill on the open channel - ' + left + ' more to clear your mark', 6);
    }
    return lifted.length ? -lifted.length : 1;
  }

  /* What in your hold could go into the tug's: contraband, by how serious
   * the tug's own faction would think it. */
  function plantables(G) {
    var ship = G && G.ship, tow = ship && ship.tow;
    if (!tow || tow.handedOff || !tow.tug) return [];
    var out = [];
    for (var cid in (ship.cargo || {})) {
      var q = ship.cargo[cid];
      if (!(q >= 1)) continue;
      var sev = contrabandSeverity(G, cid, tow.tug.fac || 'civil');
      if (sev > 0) out.push({ cid: cid, tonnes: Math.floor(q), sev: sev });
    }
    out.sort(function (a, b) { return b.sev - a.sev || b.tonnes - a.tonnes; });
    return out;
  }

  function plantInTug(sys, G, t, cid, hooks) {
    var ship = G.ship, tow = ship && ship.tow;
    if (!tow || tow.handedOff || !tow.tug) return { ok: false, why: 'not on a cable' };
    var q = Math.floor((ship.cargo || {})[cid] || 0);
    if (q < 1) return { ok: false, why: 'none aboard' };
    var tug = tow.tug;
    var sev = contrabandSeverity(G, cid, tug.fac || 'civil');
    if (!(sev > 0)) return { ok: false, why: 'nothing anyone would charge them for' };
    ship.cargo[cid] -= q;
    if (ship.cargo[cid] <= 1e-9) delete ship.cargo[cid];
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(ship);
    tow.planted = tow.planted || {};
    tow.planted[cid] = (tow.planted[cid] || 0) + q;
    var kind = sev >= FRAME_SERIOUS_SEV ? 'frameSerious' : 'frame';
    tow.framed = tow.framed === 'frameSerious' ? tow.framed : kind;
    var name = (global.Economy && global.Economy.BY_ID[cid] && global.Economy.BY_ID[cid].name) || cid;
    if (hooks && hooks.say) hooks.say(q + 't ' + name + ' goes through the cable lock into the ' + tug.name + "'s hold.", 6);
    var victim = { name: tug.name, faction: tug.fac || 'civil', kind: 'tug', live: null };
    crime(sys, G, t, kind, victim, hooks,
          { name: tug.name + "'s crew", kind: 'tug', sealed: tug.who === 'navy' });
    return { ok: true, kind: kind, tonnes: q };
  }

  /* The cable comes off at the port. Whatever is still in the tug's hold
   * goes in with her: if her crew filed, it is evidence against you and the
   * report already did its work; if they did not, the port's customs find
   * it on HER, and her operator answers for it. */
  function towDelivered(G, port, hooks) {
    var tow = G && G.ship && G.ship.tow;
    if (!tow || !tow.tug || !tow.planted) return null;
    var bits = [];
    for (var cid in tow.planted) {
      var nm = (global.Economy && global.Economy.BY_ID[cid] && global.Economy.BY_ID[cid].name) || cid;
      bits.push(tow.planted[cid] + 't ' + nm);
    }
    var line = 'Customs at ' + ((port && port.name) || 'the port') + ' board the ' + tow.tug.name + ': ' +
               bits.join(', ') + ' in her hold. Her crew are charged.';
    jot(G, 'crime', line);
    if (hooks && hooks.say) hooks.say(line, 8);
    tow.planted = null;
    return line;
  }

  /* ---- corruption: a fact about the government, and a lever on top -----
   * `sys.corruption` (buildGovernment, generate.js) is permanent and
   * deterministic — a fact about who runs the place, never touched here.
   * What lives on the SAVE is a SHIFT on top of it, keyed by star id:
   * `G.corruptionShift[id] = { v: <points>, t: <G.t when last touched> }`.
   * Positive only — nothing in this game currently makes a place cleaner,
   * only dirtier — and it decays back toward the baseline on its own,
   * because a bought official eventually retires. Read lazily rather than
   * ticked: nothing costs anything until somebody actually bribes someone,
   * the same discipline `npcShield` and the heat system already use.
   *
   * Three ways to move it, all writing through `bumpCorruption`, all read
   * back through `effectiveCorruption` — and everything that used to read
   * `sys.corruption` directly (the grey market gate, `hushQuote`'s
   * enforceability roll) now reads the effective number, because a bribe
   * that does not change what the game actually does with the place is
   * not a mechanic, it is a number in a save file:
   *
   *   - A witness PAID off (never one merely intimidated — that is fear,
   *     not corruption, and costs the player nothing to arrange) nudges it
   *     up a little. You did not set out to corrupt the place; you did it
   *     one bribe at a time.
   *   - A customs officer who takes a bribe instead of enforcing (see the
   *     new branch in `resolveScan`) nudges it up a little more — a more
   *     direct, more institutional transaction than a bystander pocketing
   *     cash to stay quiet.
   *   - `bribePort`, a deliberate lump sum the player can spend at any
   *     port's yard screen, moves it a lot in one purchase. This is "let
   *     the player corrupt a port" as its own action, not a side effect of
   *     something else. */
  var CORRUPTION_BUMP_HUSH = 1.5;       // one paid-off witness
  var CORRUPTION_BUMP_CUSTOMS = 2.5;    // one bribed inspection
  var CORRUPTION_BRIBE_AMOUNT = 40;     // the deliberate, expensive kind
  var CORRUPTION_SHIFT_CAP = 65;        // the government underneath still
                                         // shows through no matter how much
                                         // you spend
  var CORRUPTION_HALFLIFE = 21 * 86400; // s — three weeks to fade by half

  function decayedShift(G, id) {
    if (!id) return 0;
    var e = (G.corruptionShift || {})[id];
    if (!e || !e.v) return 0;
    var age = Math.max(0, (G.t || 0) - (e.t || 0));
    return e.v * Math.pow(0.5, age / CORRUPTION_HALFLIFE);
  }

  /* AND A DATED LIST BESIDE IT (2026-12-19). `corruptionShift` is one
   * record a star, overwritten by the next bribe there, and that is all
   * "how bought is this place NOW" needs. But wars.js and growth.js do not
   * ask about now: they replay a history from month 0, asking what the
   * shift was in every month along the way, and from one record the answer
   * for any month before the latest bribe is "nothing". So a second bribe
   * at a star took the first one out of the past. Measured on `kawartha`:
   * a bribe in month 12 brought an empire's first war forward four months,
   * turned a win into a loss and changed three wars; a bribe at year five
   * put the unbribed history back, and a star that had changed hands
   * changed back.
   *
   * `G.corruptionLog[id]` is every record that star has had, oldest first,
   * and nothing in it is ever rewritten - so a bribe can only change what
   * has not happened yet. A career saved before the log existed has just
   * the one record; it goes in as the first entry the first time the star
   * is bribed again, so that bribe does not wipe it either. */
  function bumpCorruption(G, amount) {
    if (!(amount > 0) || !G.here) return;
    var id = G.here.id;
    var cur = decayedShift(G, id);
    G.corruptionShift = G.corruptionShift || {};
    G.corruptionLog = G.corruptionLog || {};
    var log = G.corruptionLog[id] || (G.corruptionLog[id] = []);
    var was = G.corruptionShift[id];
    if (!log.length && was && was.v) log.push({ v: was.v, t: was.t || 0 });
    var rec = { v: Math.min(CORRUPTION_SHIFT_CAP, cur + amount), t: G.t };
    G.corruptionShift[id] = rec;
    log.push({ v: rec.v, t: rec.t || 0 });
  }

  /* `base` is whatever the caller already resolved `sys.corruption` (or its
   * legacy fallback) to be — this never re-derives that, so every call
   * site keeps its own existing fallback behaviour for a pre-Syndicate
   * save exactly as it was. `starId` defaults to the system you are
   * IN (`G.here`), which is what every gameplay check wants; the F2 chart
   * passes a star you are only looking at. */
  function effectiveCorruption(G, base, starId) {
    var id = starId || (G && G.here && G.here.id);
    var shift = decayedShift(G, id);
    /* AND THE PLANTS YOU OWN THERE (holdings.js, 2026-10-07). The comment
     * above says nothing makes a place cleaner; owning industry and running
     * it clean is the first thing that does. A durable layer rather than a
     * decaying one — it is a payroll and a security office, not a favour —
     * and it can be negative, which the bribe layer never is. */
    var H = global.Holdings;
    if (H && H.shiftOf && id) shift += H.shiftOf(G, id).corr;
    if (!shift) return base;
    return Math.max(0, Math.min(100, Math.round(base + shift)));
  }

  /* Crime score and development, through the same door. holdings.js owns
   * the arithmetic; these exist so every caller in this file asks one
   * question and an absent Holdings (a test that never loaded it) answers
   * with the generated number, exactly as before. */
  function effectiveCrime(G, sys) {
    var base = (sys && sys.crimeScore !== undefined) ? sys.crimeScore : 40;
    var H = global.Holdings;
    return (H && H.crimeOf && G && G.here) ? H.crimeOf(G, sys, G.here.id) : base;
  }
  function effectiveDev(G, port) {
    var base = (port && port.market && typeof port.market.dev === 'number') ? port.market.dev : 0.25;
    var H = global.Holdings;
    return (H && H.devOf && G && G.here) ? H.devOf(G, port, G.here.id) : base;
  }

  /* Convenience wrapper for callers (screens.js) that have a system object
   * but do not want to re-derive the legacy-save fallback themselves. */
  function systemCorruption(G, sys, starId) {
    var base = (sys && sys.corruption !== undefined) ? sys.corruption : 40;
    return effectiveCorruption(G, base, starId);
  }

  function corruptionLabel(v) {
    // Bands lined up on the two thresholds that actually mean something —
    // HUSH_MIN_CORRUPTION and the grey market's minCorrupt (60, see GUNS) —
    // rather than picked for even spacing.
    return v < HUSH_MIN_CORRUPTION ? 'clean'
         : v < 60 ? 'bribeable' : 'bought';
  }
  function violenceLabel(v) {
    return v < 15 ? 'peaceful' : v < 40 ? 'policed'
         : v < 65 ? 'rough' : 'lawless';
  }

  /* The deliberate bribe. Priced off the port's own development — a
   * wealthier, more legitimate shopfront costs more to buy into — and
   * discounted by how corrupt the place already is, because the marginal
   * bribe is always cheaper than the first one. */
  function bribeCost(G, sys, port) {
    var dev = (port && port.market && typeof port.market.dev === 'number')
      ? port.market.dev : 0.35;
    var eff = systemCorruption(G, sys) / 100;
    return Math.round(18000 * (0.5 + dev) * (1 - eff * 0.6));
  }

  /* Always returns a result object rather than `null` on refusal, so a
   * caller with no `hooks` (the yard screen, which composes its own
   * message the way every other row here does) still has something to
   * read; a caller that does pass hooks also gets the automatic `say`. */
  function bribePort(G, sys, port, hooks) {
    if (!G.here) return { ok: false, why: 'nowhere to bribe anyone from' };
    if (decayedShift(G, G.here.id) >= CORRUPTION_SHIFT_CAP - 0.5) {
      if (hooks && hooks.say) hooks.say('There is nobody left here worth buying.', 4);
      return { ok: false, maxed: true, why: 'there is nobody left here worth buying' };
    }
    var cost = bribeCost(G, sys, port);
    if (G.ship.credits < cost) {
      if (hooks && hooks.say) {
        hooks.say('Buying this place costs ' + cost + ' cr — you have ' +
                  Math.round(G.ship.credits) + '.', 5);
      }
      return { ok: false, cost: cost, why: 'short ' + Math.round(cost - G.ship.credits) + ' cr' };
    }
    G.ship.credits -= cost;
    bumpCorruption(G, CORRUPTION_BRIBE_AMOUNT);
    if (hooks && hooks.say) {
      hooks.say('Paid ' + cost + ' cr. The right people here now owe you a favour.', 6);
    }
    if (hooks && hooks.sound) hooks.sound('click');
    return { ok: true, paid: cost };
  }

  /* ---- the waste ban -----------------------------------------------------
   * "Don't jump into a system where Chernobyl drives are banned."
   *
   * Except it is not the drive that is banned, and that distinction is the
   * whole mechanic. The Syndicate bans RADIOACTIVE WASTE in the systems it
   * holds, which is both a better law and a funnier one, since their own
   * disposal arrangements consist of dumping it across everybody else's
   * back garden. What they will not have is somebody else's tailings
   * decaying in their sky.
   *
   * Because the offence is the cargo and not the hardware:
   *   - You can fly a Chernobyl into a hold quite legally. Come in cold —
   *     make the last leg on hydrogen, or sell the waste before you jump —
   *     and there is nothing to charge you with. The ban is a decision you
   *     make before committing, which is why jumpPlan quotes `arrivesDirty`
   *     rather than springing it on arrival.
   *   - It catches you even without a drive. Hauling somebody else's waste
   *     to a disposal contract through Syndicate space is the same offence,
   *     which is exactly the kind of law a protection racket writes.
   *
   * Ten thousand, and an order to leave. Paying is not optional in the
   * sense that a bounty is: this comes straight off your credits, and what
   * you cannot cover is held against you as a citation, because the people
   * levying it are standing in front of you. */
  var WASTE_FINE = 10000;
  var EXPULSION_GRACE = 900;     // s — how long before they stop asking nicely

  /* One charge per arrival. Keyed to the star and the moment you got here,
   * so re-entering later is a fresh offence and bouncing between two
   * systems is not free. */
  function wasteCustoms(G, star, sys, hooks) {
    if (!G || !star || !G.galaxy) return null;
    var Galaxy = global.Galaxy;
    if (!Galaxy || !Galaxy.wasteBanned(G.galaxy, star)) return null;

    var waste = (G.ship.cargo && G.ship.cargo.waste) || 0;
    if (waste < 0.05) return null;

    var holder = G.galaxy.factionById[star.factionId];
    var name = (holder && holder.name) || 'Local control';

    G.ship.credits -= WASTE_FINE;
    var unpaid = 0;
    if (G.ship.credits < 0) { unpaid = -G.ship.credits; G.ship.credits = 0; }
    if (unpaid > 0) {
      G.wanted = G.wanted || {};
      G.wanted.outlaw = (G.wanted.outlaw || 0) + unpaid;
    }

    /* Ordered out. Not a wall — you can stay, and nothing stops you — but
     * the doors are shut while you are carrying it and everyone here knows
     * why you are still in the sky. */
    G.expelled = { star: star.id, faction: 'outlaw', sinceT: G.t,
                   until: G.t + EXPULSION_GRACE, reason: 'waste' };

    if (hooks && hooks.say) {
      hooks.say(name + ' customs: "' + waste.toFixed(1) + ' t of tailings in your hold. ' +
                WASTE_FINE.toLocaleString() + ' cr, and then you leave."' +
                (unpaid > 0 ? '  (' + Math.round(unpaid) + ' cr of it held against you.)' : ''), 10);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return { fine: WASTE_FINE, unpaid: unpaid, waste: waste, faction: 'outlaw' };
  }

  /* Are you currently under an order to leave, here? Read by the docking
   * check — a port in a system that has expelled you does not open. */
  function expelledHere(G, star) {
    var x = G.expelled;
    if (!x || !star || x.star !== star.id) return null;
    /* Clearing it takes getting rid of the cargo, not waiting. */
    var waste = (G.ship.cargo && G.ship.cargo.waste) || 0;
    if (waste < 0.05) { G.expelled = null; return null; }
    return x;
  }

  function bountyTotal(G) {
    var sum = 0;
    for (var k in (G.wanted || {})) sum += G.wanted[k];
    return sum;
  }

  /* Wanted enough for this faction's police to act on it.
   *
   * Two ways to qualify. The accumulating bounty crossing WANTED_HUNT is
   * the old one — a career's worth of small offences eventually adds up.
   * Being FUGITIVE is the new one, and it is immediate: one unannounced
   * arrival makes this faction's patrols hostile and its doors shut, which
   * is the whole weight behind asking for clearance in the first place. */
  function wantedHere(G, faction) {
    if (G.fugitive && G.fugitive.faction === faction) return true;
    return ((G.wanted || {})[faction] || 0) >= WANTED_HUNT;
  }

  /* WHY a port will not open, in words, or null when it will.
   *
   * dockRefused answers yes or no, which is all the docking check itself
   * needs and is nowhere near enough for anything the player reads. The
   * HAIL path has explained itself since it was written — "a refusal the
   * player cannot read the reason for is indistinguishable from a bug",
   * a few hundred lines down — and the APPROACH path did not. So a barred
   * station looked exactly like an auto-dock that could not fly: the
   * autopilot flew the whole approach, sat in the envelope, and nothing
   * happened. Astra hit precisely that and reported it as a bug, which is
   * the correct thing to call it.
   *
   * One function, and every reader of a refusal goes through it - the
   * clearance included (clearanceRefusal), so a port never says a berth is
   * yours and then keeps the door shut. `say` is the reason as the port's own
   * controller puts it over the radio; `text` is the same thing told to the
   * pilot by the ship. */
  function dockRefusal(G, port) {
    if (!port) return null;
    /* A station a torpedo has holed is not taking ships until it is fixed. */
    var sab = global.Mining && global.Mining.sabotaged(G, port, G.t);
    if (sab) {
      var mend = Math.ceil((sab.until - G.t) / 86400);
      return { why: 'sabotaged', short: 'DAMAGED',
               text: 'berths shut after a torpedo strike - ' + mend + ' days to repair',
               say: 'Our berths are shut after a torpedo strike, ' + mend +
                    (mend === 1 ? ' day' : ' days') + ' to repair.' };
    }
    /* Under an order to leave, nothing here opens for you. Not a separate
     * punishment so much as the same one: "and then you leave" is not a
     * request if you can still dock, refuel and carry on trading. Dumping
     * or selling the waste lifts it immediately — see expelledHere. */
    if (G.expelled && G.here && expelledHere(G, G.here)) {
      return { why: 'expelled', short: 'ORDERED OUT',
               text: 'you are under an order to leave this system — sell or dump ' +
                     'the tailings and every door here opens again',
               say: 'You are under an order to leave this system. Sell or dump the tailings and we open again.' };
    }
    /* SHE DOES NOT FIT (2026-10-19). An XL hull — a liner, a bulk carrier,
     * a capital — ties up only where a port was built to take her: a
     * shipyard, a highport, a fleet carrier. Never a pad, never a hole in
     * a moon. Astra: "too big to dock at ordinary ports." */
    var hullNow = G.ship && G.ship.hullId;
    if (hullNow && HULLS[hullNow] && HULLS[hullNow].size === 'XL' && !takesXL(port)) {
      return { why: 'toobig', short: 'TOO BIG',
               text: 'the ' + HULLS[hullNow].name + ' is too big for this port — she ties up ' +
                     'only at shipyards, highports and fleet carriers',
               say: 'The ' + HULLS[hullNow].name + ' is too big for us. Try a shipyard, a highport or a fleet carrier.' };
    }
    /* AND AT HER TRUE SIZE (2026-10-25): a 250 m Capital or a 300 m Carrier
     * goes only where a bay is big enough to take her — measured, as every
     * berth is (sim.js berthFitsHull). Every yard and highport a seed deals has
     * one (generate.js STATION_MIN, 2026-12-26); one built since may not. */
    var SimG = global.Sim;
    if (hullNow && SimG && SimG.berthFitsHull && !SimG.berthFitsHull(G.ship, port)) {
      return { why: 'toobig', short: 'TOO BIG',
               text: 'no bay here takes the ' + HULLS[hullNow].name + ' — she wants a bigger yard or highport',
               say: 'No bay here takes the ' + HULLS[hullNow].name + '. Try a bigger yard or highport.' };
    }
    if (port.faction && wantedHere(G, port.faction)) {
      var fug = G.fugitive && G.fugitive.faction === port.faction;
      return fug
        ? { why: 'fugitive', short: 'FUGITIVE',
            text: 'they have you down as a fugitive — that is what arriving ' +
                  'unannounced costs. Nothing of theirs will open.' }
        : { why: 'wanted', short: 'WANTED',
            text: 'your bounty with them is past what they will overlook — ' +
                  'pay it off somewhere that will still take you' };
    }
    return null;
  }

  function dockRefused(G, port) { return !!dockRefusal(G, port); }

  /* WHY A GROUND PAD WILL NOT TAKE YOU DOWN, or null when it will.
   *
   * The same answer as every other door's but for one case. A pad still takes
   * a wanted pilot, and books the arrival: nobody can stop you landing on
   * dirt, and that is the smuggler's way home. It does not take a hull that
   * does not fit the shed, or anyone while the berths are shut or the order
   * to leave stands. Sim.padCapture knows none of this and took them all, so
   * a Capital was carried down into a mining bunker. */
  function padRefusal(G, port) {
    if (!port || !port.surface) return null;
    var no = dockRefusal(G, port);
    return no && no.why !== 'wanted' && no.why !== 'fugitive' ? no : null;
  }

  /* Paying a bounty off costs more than the bounty — fines, lawyers, and
   * the port's cut — and can only be done somewhere that will still let you
   * dock, which is the entire punishment. */
  function payBounty(G, faction) {
    var owed = (G.wanted || {})[faction] || 0;
    if (!owed) return 0;
    var cost = Math.round(owed * 1.6);
    if (G.ship.credits < cost) return -cost;
    G.ship.credits -= cost;
    delete G.wanted[faction];
    jot(G, 'law', 'Cleared a bounty with ' + facName(G, faction) + ': ' + cost + ' cr');
    return cost;
  }

  /* ---- WORKING IT OFF (2026-11-18) -------------------------------------------
   * Astra: "security should detain you when you're wanted, but if you don't
   * have enough money to pay your fine that shouldn't be game breaking,
   * instead, the option to run missions for that station/faction until
   * your fine is paid off, and the missions pay half as much."
   *
   * So a fine you cannot pay becomes a debt to that faction, of exactly
   * what settling it would have cost (the same 1.6x, or 1.2x for a
   * fugitive turning themselves in). Agreeing to it clears the bounty and
   * the fugitive flag at once - you are on terms with them, their ports
   * open and their police stop asking - and from then on every contract
   * for that faction pays you half; the other half goes to the debt until
   * it is gone. Nothing else changes: their standing still moves the way
   * a contract moves it.
   *
   * `G.workoff[fac]` = credits still owed. Saved (save.js). */
  function settleCost(G, faction) {
    var owed = (G.wanted || {})[faction] || 0;
    var fug = G.fugitive && G.fugitive.faction === faction;
    if (fug && !owed) owed = G.fugitive.amount || 0;
    return owed ? Math.round(owed * (fug ? 1.2 : 1.6)) : 0;
  }
  function workOff(G, faction) {
    var cost = settleCost(G, faction);
    if (!cost) return 0;
    G.workoff = G.workoff || {};
    G.workoff[faction] = (G.workoff[faction] || 0) + cost;
    if (G.wanted) delete G.wanted[faction];
    if (G.fugitive && G.fugitive.faction === faction) G.fugitive = null;
    jot(G, 'law', 'Agreed to work off ' + cost + ' cr owed to ' + facName(G, faction) +
        ': their contracts pay half until it is cleared');
    return cost;
  }
  function workOffOwed(G, faction) { return Math.round((G.workoff || {})[faction] || 0); }
  /* A contract fee for `faction`: what you keep, what went to the debt, and
   * what is left. The debt takes half (rounded up), never more than it is
   * owed, so the last contract pays you the rest. */
  function garnish(G, faction, pay) {
    var owed = (G.workoff || {})[faction] || 0;
    if (!(owed > 0) || !(pay > 0)) return { kept: pay, took: 0, left: 0 };
    var take = Math.min(owed, Math.ceil(pay / 2));
    var left = Math.max(0, Math.round(owed - take));
    if (left > 0) G.workoff[faction] = left;
    else {
      delete G.workoff[faction];
      jot(G, 'law', 'Worked off the debt to ' + facName(G, faction) + '. Their contracts pay in full again');
    }
    return { kept: pay - take, took: take, left: left };
  }

  /* ---- searches ----------------------------------------------------------
   * Sim.updateEncounters hands back a one-shot `scanNow` the instant a
   * police patrol has held alongside long enough to inspect you — no
   * player input needed, unlike a pirate's demand. This is where it is
   * actually resolved: is there a search at all, and if so, is anything
   * flagged aboard.
   *
   * Two independent rolls, on purpose. `sys.crimeScore` (buildGovernment,
   * generate.js) sets how likely the search itself is — a permissive
   * system's police wave most ships through, a strict one checks nearly
   * everyone. Whether contraband turns up is not a roll at all: it is
   * just whatever `Eco.BY_ID[cid].contraband` cargo is actually in the
   * hold. Crime permissivity governs getting CAUGHT, never what exists to
   * find — that would make a lucky roll retroactively legal, which is
   * backwards. */
  /* ==== THE CROOKED LAW (ship AI slice 4, 2026-11-22) =====================
   * claude/ship-ai-profiles.md section 3 and section 7 item 4. Until now a
   * scan's envelope was a dice roll on the system's corruption. Now it is
   * HER: the inspector's own probity (ShipAI.dials - the system pulls it,
   * it does not set it), and whether anybody honest is watching.
   *
   *   LAXITY    a bent cop looks less hard, and an undisciplined one too.
   *   ENVELOPE  contraband found: a bent inspector with no other patrol in
   *             sight takes a quiet word; an honest one never does, in any
   *             system; a bent one under a colleague's eye writes it up.
   *   SHAKEDOWN in a BOUGHT system, a bent inspector alone with you wants
   *             an "inspection fee" whether your hold is clean or not.
   *             Astra: pay, refuse or report. Pay and she waves you on;
   *             refuse and she turns your hold over properly and writes
   *             you up for something small; report her and it is a gamble
   *             on there being somebody straight left to hear it.
   *
   * With no ship AI loaded, the old dice stand everywhere. */
  var WITNESS_KM = 30000;              // another patrol this close is watching (Sim POLICE_DETERRENT)
  var SHAKEDOWN_MIN_CORRUPTION = 60;   // "bought" (corruptionLabel)
  var SHAKEDOWN_S = 25;                // she waits this long for an answer
  var SHAKEDOWN_CITATION = [60, 240];  // the "something small", by her greed
  var REPORT_STANDING = -6;            // her friends hear you went over her head
  var TROUBLE_S = 30 * 86400;          // ...and every bent cop here searches you for a month
  function SAI() { return global.ShipAI; }
  function inspectorOf(G, sys, spec) {
    if (!SAI() || !SAI().dials || !spec) return null;
    try { return SAI().dials(G, sys, spec); } catch (e) { return null; }
  }
  /* Is another lawful patrol in sight of her? The bent cop's witness check
   * is the one the pirates use to pick their moment (design section 3). */
  function lawWitness(sys, spec, t) {
    var Sm = global.Sim, here = spec && spec.live ? spec.live.pos : null;
    if (!Sm || !here) return null;
    var pats = sys.patrols || [];
    for (var i = 0; i < pats.length; i++) {
      var p = pats[i];
      if (p === spec || p.dead || p.outlaw || p.faction === 'outlaw') continue;
      if (p.kind !== 'police' && p.kind !== 'navy') continue;
      var st = p.live || (Sm.patrolState ? Sm.patrolState(p, sys, t) : null);
      if (st && st.pos && V.dist(st.pos, here) < WITNESS_KM) return p;
    }
    return null;
  }
  function troubleKey(G) { return (G.here && G.here.id) || 'here'; }
  function marked(G) {
    var e = G.troublemaker && G.troublemaker[troubleKey(G)];
    return !!(e && G.t - e < TROUBLE_S);
  }
  /* What she asks: a slice of what you carry and what you hold, never
   * less than the price of the paperwork. Greedier asks more. */
  function shakedownFee(G, d) {
    var Eco = global.Economy, v = 0, ship = G.ship;
    for (var cid in (ship.cargo || {})) {
      var c = Eco && Eco.BY_ID ? Eco.BY_ID[cid] : null;
      if (c && !c.waste) v += (ship.cargo[cid] || 0) * (c.base || 0);
    }
    var g = d ? d.greed : 0.5;
    return Math.max(80, Math.round((v * 0.03 + (ship.credits || 0) * 0.02) * (0.6 + 0.8 * g) / 10) * 10);
  }
  function shakedownWanted(G, sys, spec, d) {
    if (!d || !d.bent || spec.faction === 'outlaw') return false;
    if (systemCorruption(G, sys) < SHAKEDOWN_MIN_CORRUPTION) return false;
    return !lawWitness(sys, spec, G.t);
  }
  /* Your answer (main.js: C pay, X refuse, Z report; or the clock). */
  function answerShakedown(G, how, hooks) {
    var sd = G.shakedown;
    if (!sd) return null;
    G.shakedown = null;
    var spec = sd.spec, sys = G.sys, ship = G.ship;
    var say = function (m, s) { if (hooks && hooks.say) hooks.say(m, s || 6); };
    var onTake = function () {
      G.onTheTake = G.onTheTake || {};
      var k = troubleKey(G) + '|' + spec.id, e = G.onTheTake[k] || { name: spec.name, star: troubleKey(G), n: 0 };
      e.n++; e.at = G.t; G.onTheTake[k] = e;
    };
    if (how === 'pay') {
      if ((ship.credits || 0) < sd.fee) { how = 'refuse'; say('You cannot cover ' + sd.fee + ' cr - she takes that as a no.', 5); }
      else {
        ship.credits -= sd.fee;
        bumpCorruption(G, CORRUPTION_BUMP_CUSTOMS);
        onTake();
        say(spec.name + ' pockets ' + sd.fee + ' cr of "inspection fee" and waves you on.', 6);
        if (hooks && hooks.sound) hooks.sound('click');
        return { paid: sd.fee };
      }
    }
    if (how === 'report') {
      /* Somebody straight to hear it: an honest officer of her own force in
       * the system, or the navy. A bought system has few of either. */
      var straight = (sys.patrols || []).filter(function (p) {
        if (p === spec || p.dead || p.outlaw || p.faction === 'outlaw') return false;
        if (p.kind !== 'police' && p.kind !== 'navy') return false;
        var dd = inspectorOf(G, sys, p);
        return dd && !dd.bent;
      });
      var odds = Math.max(0.05, Math.min(0.85, (straight.length ? 0.55 : 0.12) * (1.4 - systemCorruption(G, sys) / 100)));
      var roll = hashUnit('report|' + (G.seed || '') + '|' + spec.id + '|' + Math.floor(G.t / 3600));
      if (roll < odds) {
        spec.dead = true; spec.live = null; spec.suspended = { by: straight[0] ? straight[0].name : 'the navy', at: G.t };
        G.suspended = G.suspended || {};
        G.suspended[troubleKey(G) + '|' + spec.id] = { name: spec.name, at: G.t };
        if (global.Sim && sys) { sys._ships = null; sys._traffic = null; }
        say((straight[0] ? straight[0].name : 'The navy') + ' takes your report. ' + spec.name +
            ' is recalled to answer for it - she will not be stopping anybody for a while.', 8);
        if (global.Missions && spec.faction) global.Missions.bumpStanding(G, spec.faction, 2);
        return { reported: true, upheld: true, odds: odds };
      }
      G.troublemaker = G.troublemaker || {};
      G.troublemaker[troubleKey(G)] = G.t;
      if (global.Missions && spec.faction) global.Missions.bumpStanding(G, spec.faction, REPORT_STANDING);
      say('Your report goes nowhere - and ' + spec.name + '\'s friends hear who made it. Expect to be searched here.', 8);
      onTake();
      return { reported: true, upheld: false, odds: odds };
    }
    /* Refused (or no answer): she does it by the book, and then some. */
    onTake();
    var r = resolveScan(G, spec, hooks, { force: true, noEnvelope: true });
    if (r && !r.contraband) {
      var d = sd.dials;
      var cite = Math.round(SHAKEDOWN_CITATION[0] + (SHAKEDOWN_CITATION[1] - SHAKEDOWN_CITATION[0]) * (d ? d.greed : 0.5));
      var fac = spec.faction || 'civil';
      G.wanted = G.wanted || {};
      G.wanted[fac] = (G.wanted[fac] || 0) + cite;
      say(spec.name + ' finds nothing, and cites you anyway - "an obstructed inspection", ' + cite + ' cr.', 7);
      r.cited = cite;
    }
    return r;
  }
  function hashUnit(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  }
  /* A recalled cop stays recalled for a month, across arrivals and loads. */
  var SUSPENDED_S = 30 * 86400;
  function applySuspensions(G, sys, starId) {
    if (!G.suspended || !sys || !sys.patrols) return;
    sys.patrols = sys.patrols.filter(function (p) {
      var e = G.suspended[starId + '|' + p.id];
      if (!e) return true;
      if (G.t - e.at > SUSPENDED_S) { delete G.suspended[starId + '|' + p.id]; return true; }
      return false;
    });
  }
  /* The clock on her patience (main.js every frame). */
  function tickShakedown(G, hooks) {
    var sd = G.shakedown;
    if (!sd) return;
    var sp = sd.spec;
    if (!sp || sp.dead || !sp.live || G.ship.docked || G.ship.landed) { G.shakedown = null; return; }
    if (G.t >= sd.until) {
      if (hooks && hooks.say) hooks.say(sp.name + ' takes your silence as a no.', 4);
      answerShakedown(G, 'refuse', hooks);
    }
  }

  function resolveScan(G, spec, hooks, opts) {
    opts = opts || {};
    var Economy = global.Economy;
    var sys = G.sys, ship = G.ship;
    var crime = effectiveCrime(G, sys);
    var searchChance = Math.max(SEARCH_FLOOR, 1 - (crime / 100) * 0.85);
    /* HER, not the system (slice 4): a bent inspector looks less hard, an
     * undisciplined one too. And in a bought system, alone with you, she
     * wants paying first. */
    var dials = inspectorOf(G, sys, spec);
    if (dials && !opts.force) {
      if (dials.bent) searchChance *= 0.6;
      searchChance *= 0.7 + 0.3 * (dials.discipline === undefined ? 0.5 : dials.discipline);
      if (marked(G) && dials.bent) searchChance = 1;      // you reported one of theirs
      if (shakedownWanted(G, sys, spec, dials) && !G.shakedown) {
        var fee = shakedownFee(G, dials);
        G.shakedown = { spec: spec, fee: fee, at: G.t, until: G.t + SHAKEDOWN_S, dials: dials };
        if (hooks && hooks.say) hooks.say(spec.name + ': "Inspection fee, captain. ' + fee + ' cr and you are on your way." ' +
                                          'C pay  ·  X refuse  ·  Z report her', 9);
        if (hooks && hooks.sound) hooks.sound('warn');
        return { searched: false, shakedown: true, fee: fee };
      }
    }
    if (opts.force) searchChance = 1;
    /* REFUSED THE TITHE (tithe.js): the overboss's own patrols take you
     * for Navy or Police in plain clothes, and look. */
    var suspect = spec.faction === 'outlaw' && global.Tithe && global.Tithe.suspected(G, sys, G.t);
    if (suspect) searchChance = Math.max(searchChance, global.Tithe.SUSPECT_SEARCH);
    /* A hull jamming with no ID gets searched, always. */
    if (ship.ecmLoud) searchChance = 1;

    if (Math.random() >= searchChance) {
      if (hooks && hooks.say) hooks.say(spec.name + ': routine hail — you are clear', 4);
      return { searched: false };
    }

    var scanFac = spec.faction || 'civil';
    /* AN INFILTRATION RUN IS BLOWN BY A SEARCH (arcs.js sequels): the
     * contract lapses now and the chain breaks on the next tick. */
    (G.missions || []).forEach(function (mm) {
      if (!mm.infiltrate || mm.blownBy) return;
      mm.blownBy = spec.name || 'a patrol';
      mm.deadline = Math.min(mm.deadline, (G.t || 0) - 1);
      if (hooks && hooks.say) hooks.say('SEARCHED - ' + mm.blownBy + ' has seen your hold. The run is blown.', 7);
    });
    /* Rock torpedoes first, by their own rule (torpedoSearch): Syndicate
     * charges always, Guild ones only heading in to a station. */
    torpedoSearch(G, scanFac, G.t, hooks, spec.name);
    var found = [];
    for (var cid in ship.cargo) {
      if (!(ship.cargo[cid] > 1e-9)) continue;
      var sev = contrabandSeverity(G, cid, scanFac);
      if (sev > 0) found.push({ cid: cid, sev: sev });
      /* Stolen ore (claims.js): only the hot tonnes, and not to an
       * outlaw inspector, who is the one buying it. */
      else if (scanFac !== 'outlaw' && global.Claims && global.Claims.hotOf(G, cid) >= 1) {
        found.push({ cid: cid, sev: 1, hot: global.Claims.hotOf(G, cid) });
      }
    }
    /* SEALED COURIER PARCELS (2026-11-01). Searched like anything else in
     * the hold, but graded by what is inside the seal. A dirty one is
     * seized and fined; the standing hit is left out below, because a
     * sealed parcel is not your crime (Astra's call, PLAN.md Phase 10).
     * Opened, it is no longer a parcel: breakSeal turns it into the
     * contraband it was, and the loop above finds it as that. */
    if (global.Missions && global.Missions.sealedParcelsAboard) {
      global.Missions.sealedParcelsAboard(G).forEach(function (m) {
        if (!m.contents || !m.contents.cid) return;
        var psev = contrabandSeverity(G, m.contents.cid, scanFac);
        if (psev > 0) found.push({ cid: 'parcel', sev: psev, parcel: m });
      });
    }
    var hotDrones = (scanFac !== 'outlaw' && ship.hotDrones > 0) ? ship.hotDrones : 0;
    if (hotDrones) found.push({ cid: null, sev: 1, drones: hotDrones });
    if (!found.length) {
      if (hooks && hooks.say) hooks.say(spec.name + (suspect ? ' turns your hold over — you refused the tithe — and finds nothing' : ' scans your hold — nothing flagged, cleared'), 5);
      if (hooks && hooks.sound) hooks.sound('click');
      return { searched: true, contraband: false };
    }

    /* Caught red-handed is not the end of it where the inspector can be
     * bought. This is corruption's own consequence, distinct from what
     * violence already does above (a lawless place simply has nobody to
     * do the searching) — here somebody DOES search, and DOES find it, and
     * takes a cut instead of writing it up. Below HUSH_MIN_CORRUPTION
     * there is nobody to take the offer, same floor the witness system
     * uses, and the chance never reaches certainty: a corrupt port still
     * has the occasional inspector who is not for sale. */
    var corrupt = systemCorruption(G, sys);
    var bribeChance = Math.max(0, Math.min(0.75, (corrupt - HUSH_MIN_CORRUPTION) / 100));
    /* Slice 4: whether SHE takes it. Bent and unwatched, she does; honest,
     * never, wherever she serves; bent under a colleague's eye, she
     * writes it up like anyone. */
    var takes = dials ? (dials.bent && !lawWitness(sys, spec, G.t)) : (bribeChance > 0 && Math.random() < bribeChance);
    if (opts.noEnvelope) takes = false;
    if (takes) {
      var wouldBeFine = 0;
      found.forEach(function (f) { wouldBeFine += fineFor(f.drones ? f.drones * 5 : f.parcel ? (f.parcel.tonnes || 1) : f.hot || ship.cargo[f.cid], f.sev); });
      var ask = Math.max(50, Math.round(wouldBeFine * 0.55));
      if (ship.credits >= ask) {
        ship.credits -= ask;
        bumpCorruption(G, CORRUPTION_BUMP_CUSTOMS);
        if (hooks && hooks.say) {
          hooks.say(spec.name + ' finds it — and a quiet word costs you ' + ask +
                    ' cr. Cargo stays aboard.', 6);
        }
        if (hooks && hooks.sound) hooks.sound('click');
        return { searched: true, contraband: true, bribed: true, paid: ask };
      }
      // Can't afford the quiet word — the book gets thrown after all.
    }

    var fine = 0, seized = [], worst = 0, sealedOnly = true;
    found.forEach(function (f) {
      if (f.parcel) {
        /* Fined on its one tonne at its own severity, and it does NOT set
         * `worst`: the standing hit below is for what you knowingly
         * carried. */
        fine += fineFor(f.parcel.tonnes || 1, f.sev);
        seized.push('a sealed parcel (' + f.parcel.contents.name.toLowerCase() + ')');
        global.Missions.seizeSealedParcel(G, f.parcel);
        return;
      }
      sealedOnly = false;
      if (f.drones) {
        fine += fineFor(f.drones * 5, f.sev);
        if (f.sev > worst) worst = f.sev;
        seized.push(f.drones + ' stolen drone' + (f.drones === 1 ? '' : 's'));
        ship.drones = Math.max(0, (ship.drones || 0) - f.drones); ship.hotDrones = 0;
        return;
      }
      var qty = f.hot || ship.cargo[f.cid];
      fine += fineFor(qty, f.sev);
      if (f.sev > worst) worst = f.sev;
      seized.push(qty.toFixed(0) + 't ' + (f.hot ? 'stolen ' : '') + Economy.BY_ID[f.cid].name);
      if (f.hot) {
        ship.cargo[f.cid] -= qty; if (ship.cargo[f.cid] <= 1e-9) delete ship.cargo[f.cid];
        if (ship.hot) delete ship.hot[f.cid];
      } else delete ship.cargo[f.cid];
    });
    if (global.Sim) global.Sim.refreshShip(ship);
    fine = Math.round(fine);

    var fac = scanFac;
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + fine;
    /* The faction remembers a smuggler the same way it remembers a blown
     * contract — bumpStanding lives in missions.js, which always loads
     * after combat.js, so it is only ever resolved here, at call time.
     *
     * Graded by the WORST thing found, not the sum: being caught with a
     * hold of narcotics and one tonne of naval fuel is a naval-fuel
     * problem, and averaging it would say otherwise. */
    if (global.Missions && !sealedOnly) {
      global.Missions.bumpStanding(G, fac, STANDING_HIT[worst] || STANDING_HIT[1]);
    }

    if (hooks && hooks.say) {
      hooks.say((worst >= 3 ? 'NAVAL MATERIEL FOUND: ' : 'CONTRABAND FOUND: ') +
                seized.join(', ') + ' seized — fined ' + fine + ' cr' +
                (sealedOnly ? '. The courier contract is void; the seal kept your name clean.' : ''), 8);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return { searched: true, contraband: true, fine: fine, seized: seized,
             severity: worst, sealedOnly: sealedOnly };
  }

  /* ---- dumping ----------------------------------------------------------
   * Throwing reactor waste out of the airlock instead of paying a
   * reprocessing plant to take it. This is the one jettison that is a
   * crime: ordinary cargo is your property and nobody cares where it ends
   * up, but waste is a liability you were PAID to accept, and dumping it
   * hands that liability to whoever lives downrange.
   *
   * It is a victimless crime in the sense crime() means — there is no ship
   * to squawk a distress call — so it cannot go through crime(). What it
   * shares is the witness test: `witnessNear` already answers "was anyone
   * in this patch of space", counting stations as well as ships, and that
   * is exactly the question. Being alone when you do it is the whole
   * defence.
   *
   * Two rolls, the same shape resolveScan uses. Whether anyone SEES it is
   * geometry and nothing else. Whether a witness bothers to REPORT it is
   * crimeScore: a permissive system's traffic looks the other way, a
   * strict one calls it in every time. Note what that makes the exploit
   * into — dumping is still viable, but only out in the dark, far from the
   * ports, which is a long way from the industrial worlds that pay you to
   * take the stuff. That is the same geography the honest disposal run
   * already trades on, which is the point: the shortcut now costs the
   * thing it was invented to avoid. */
  function dumping(sys, G, t, cid, tonnes, hooks) {
    var Economy = global.Economy;
    var com = Economy && Economy.BY_ID[cid];
    if (!com || !com.waste || !(tonnes > 0)) return null;

    var witness = witnessNear(sys, t, G.ship.pos, null, G);
    if (!witness) {
      /* Nobody saw it. The canister is still out there with your cargo on
       * it, which is why main.js marks it — evidence outlives the act. */
      if (hooks && hooks.say) {
        hooks.say(tonnes.toFixed(1) + 't of waste dumped — nobody out here saw it', 5);
      }
      return { witnessed: false, reported: false };
    }

    var crime = effectiveCrime(G, sys);
    var reportChance = Math.max(REPORT_FLOOR, 1 - (crime / 100) * 0.85);
    var who = witness.name || 'a nearby ship';

    if (Math.random() >= reportChance) {
      if (hooks && hooks.say) {
        hooks.say(who + ' watched you dump ' + tonnes.toFixed(1) +
                  't of waste — and said nothing', 5);
      }
      return { witnessed: true, reported: false };
    }

    /* Whose bounty. A police cutter or a station IS the jurisdiction and
     * carries the right faction already; a passing freighter is not, it
     * merely calls someone. So a factionless witness falls through to
     * whoever holds this system rather than pinning the fine on the ship
     * that happened to be looking.
     *
     * witnessNear hands back a LIVE STATE for a ship (and the body itself
     * for a station); a live state carries no faction, so the spec behind
     * it is where to look. Missing that is why the fine first landed on
     * the system holder every time, including when a faction's own police
     * cutter was the one watching. */
    var fine = Math.round(tonnes * DUMPING_FINE_PER_TONNE);
    var fac = witness.faction ||
              (witness.spec && witness.spec.faction) ||
              (sys && sys.factions && sys.factions[0] && sys.factions[0].id) ||
              'civil';
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + fine;
    if (global.Missions) global.Missions.bumpStanding(G, fac, -12);

    if (hooks && hooks.say) {
      hooks.say('ILLEGAL DUMPING reported by ' + who + ' — bounty now ' +
                Math.round(G.wanted[fac]) + ' cr', 7);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return { witnessed: true, reported: true, fine: fine, faction: fac };
  }

  /* ---- docking clearance -------------------------------------------------
   * Every port, orbital or on the ground, expects to be hailed before you
   * arrive. Open ground does not: setting down in the wilderness, away from
   * any pad, remains nobody's business and is deliberately still the way a
   * wanted pilot gets home. What changed is that USING A PORT is a thing you
   * are granted, not a thing you take.
   *
   * The gate is SOFT, on purpose. The clamps will still take you uncleared —
   * a station that physically refuses is a wall, and a wall cannot be played
   * against — but arriving unannounced is an offence, priced like any other,
   * and a permissive system will barely look up. That makes it a decision
   * with a cost rather than a door that is locked.
   *
   * Clearance does not expire on a clock. It is granted until you use it or
   * leave the system, which keeps the tension on WHETHER YOU ARE WELCOME
   * rather than on a countdown the player has to watch. */

  /* Flat, and deliberately not scaled by local tolerance any more. The
   * earlier version charged 390 cr in a strict system and 39 in a lawless
   * one, which made the frontier feel loose — but the consequence that
   * actually bites is now FUGITIVE status, not the money, and a headline
   * number that moves around is harder to learn than one that does not.
   * Local tolerance still decides how hard they chase you. */
  var UNCLEARED_FINE = 500;      // cr, flat
  var HOSTILE_STANDING = -40;    // matches Missions.standingLabel's 'HOSTILE'

  /* ---- cutting the line --------------------------------------------------
   * A full port refuses clearance and tells you to hold. The clamps still
   * take you — the gate stays soft, for the same reason it always was — so
   * you CAN put your hull in a berth somebody else is queued for. Doing it
   * is free the first ten times and then it is not.
   *
   * FREE_JUMPS is not leniency for its own sake. A penalty that starts on the
   * first offence teaches the player that the queue is a wall, and the whole
   * point of a soft gate is that it is a decision with a price. Ten is enough
   * that a pilot who does it in an emergency never notices, and few enough
   * that one who does it as a habit ends up unwelcome. After that each
   * offence is a flat -1 with that faction, cumulative and permanent until
   * they earn it back the ordinary way.
   *
   * -1 rather than a scaling penalty deliberately: it has to be legible.
   * "Every time I barge in I lose a point" is a rule a player can hold in
   * their head and choose against. */
  var FREE_JUMPS = 10;
  var JUMP_STANDING = -1;

  function queueJumpsOf(G, fac) {
    return ((G && G.queueJumps) || {})[fac] || 0;
  }

  /* Books one line-cut against a faction and returns what it cost, so the
   * caller can tell the player rather than silently docking their standing. */
  function bookQueueJump(G, fac) {
    G.queueJumps = G.queueJumps || {};
    var n = (G.queueJumps[fac] || 0) + 1;
    G.queueJumps[fac] = n;
    if (n <= FREE_JUMPS) {
      return { count: n, standing: 0, remaining: FREE_JUMPS - n };
    }
    if (global.Missions) global.Missions.bumpStanding(G, fac, JUMP_STANDING);
    return { count: n, standing: JUMP_STANDING, remaining: 0 };
  }

  function portKey(port) {
    if (!port) return null;
    return typeof port === 'string' ? port : (port.id || null);
  }

  function isCleared(G, port) {
    var k = portKey(port);
    return !!(k && G.ship && G.ship.cleared && G.ship.cleared[k]);
  }

  /* Hail a port and ask. Returns { granted, reason, text } — the text is
   * what the port says back, because a refusal the player cannot read the
   * reason for is indistinguishable from a bug. */
  /* A wait a pilot can act on. Seconds are useless past a minute and hours
     are useless under one. */
  function fmtWait(s) {
    if (!isFinite(s) || s <= 0) return 'moments';
    if (s < 90) return Math.round(s) + 's';
    if (s < 5400) return Math.round(s / 60) + ' min';
    return (s / 3600).toFixed(1) + ' hr';
  }

  /* WHY THIS PORT WOULD SAY NO, or null when it would say yes.
   *
   * Split out of requestClearance because two callers now need the same
   * judgement and only one of them is allowed to speak: the port calls YOU
   * on approach (autoClearance) and must stay silent when the answer is a
   * refusal, or every wanted pilot in the game would be nagged by every
   * marker they drifted past. Same shape as dockRefusal, one line above the
   * yes/no, for the same reason — a port that answers one way in words and
   * another in fact is the disagreement both of these exist to prevent.
   *
   * SO IT ASKS THE DOOR FIRST (2026-12-26). It knew about wanted, hostile and
   * full, and not about the rest of dockRefusal: a hull too big for the port,
   * berths shut by a torpedo, an order to leave. A Capital, a Crawler or a
   * Carrier was told "Cleared in, berth is yours" at most ports and then
   * "Docking DENIED" at the door. Two refusals are this function's alone,
   * because the clamps still take the ship and price it: hostile, and full. */
  function clearanceRefusal(G, port, berths) {
    var name = (port && port.name) || 'Port control';
    var fac = (port && port.faction) || 'civil';

    var shut = dockRefusal(G, port);
    if (shut && shut.say) {
      /* An emergency does not make a bay bigger or mend a holed one. She is
       * told which port will have her, which is what she needs to know. */
      var sos = global.ShipSystems && global.ShipSystems.emergency(G.ship);
      var alt = sos ? nearestOpenPort(G, port) : null;
      return { granted: false, reason: shut.why, elsewhere: alt ? alt.id : null,
               text: name + ': "' + shut.say + (sos
                 ? (alt ? ' ' + alt.name + ' is the nearest that can take you.'
                        : ' No port in this system can take you. Call for a rescue.')
                 : '') + ' Clearance DENIED."' };
    }

    if (wantedHere(G, fac)) {
      /* The same bounty that already closed the station doors. It now
       * closes the ground ones too, which is the point of the change —
       * and is exactly why wilderness landing had to stay open. */
      return { granted: false, reason: 'wanted',
               text: name + ': "You are wanted here. Clearance DENIED."' };
    }
    if (hostileHere(G, fac)) {
      return { granted: false, reason: 'hostile',
               text: name + ': "We know who you are. Clearance DENIED."' };
    }
    /* AN EMERGENCY BERTH IS ALWAYS FREE (2026-11-09). A ship whose life
     * support is failing — a leak from a micrometeoroid or a fight
     * (systems.js emergency) — is not told to hold at the marker while her
     * crew suffocate. Astra's design note from 2026-10-16 already had it:
     * "an always-free emergency berth (ships and escape pods)". Wanted and
     * hostile still refuse above: an emergency excuses arriving
     * unannounced, not arriving at a door that is shut to you. */
    if (berths && berths.full && global.ShipSystems && global.ShipSystems.emergency(G.ship)) {
      return null;
    }
    if (berths && berths.full) {
      /* Not a refusal of YOU — a refusal of the moment, and it says so and
         says how long. A hold with no number attached is indistinguishable
         from being turned away. */
      var jumps = queueJumpsOf(G, fac);
      var res = { granted: false, reason: 'full', wait: berths.waitFor,
                  queue: berths.occupied, capacity: berths.capacity,
                  text: name + ': "All ' + berths.capacity + ' berths occupied. Hold at the marker — ' +
                        fmtWait(berths.waitFor) + ' until a berth frees."' };
      /* "Until a berth frees", not "to the next departure" (2026-11-03): a
       * port holding more ships than berths frees one only after several
       * leave, and Sim.berthStatus's wait now counts to that one. */
      if (jumps >= FREE_JUMPS) {
        res.text += ' [' + jumps + ' unauthorised arrivals on your record here]';
      }
      return res;
    }
    return null;
  }

  /* The nearest port in the system that would have her, or null: its door
   * open to her and its people not hostile. Nearest first, so the bays that
   * have to be measured (Sim.berthFitsHull) are as few as they can be. */
  function nearestOpenPort(G, butNot) {
    var Sim = global.Sim, ports = (G.sys && G.sys.ports) || [];
    if (!Sim || !Sim.bodyPosition || !G.ship || !G.ship.pos) return null;
    var near = ports.filter(function (p) { return p !== butNot && p.docking; })
      .map(function (p) { return { p: p, d: V.dist(Sim.bodyPosition(p, G.sys, G.t), G.ship.pos) }; })
      .sort(function (a, b) { return a.d - b.d; });
    for (var i = 0; i < near.length; i++) {
      var p = near[i].p;
      if (!hostileHere(G, p.faction || 'civil') && !dockRefusal(G, p)) return p;
    }
    return null;
  }

  function hostileHere(G, fac) { return ((G.standing || {})[fac] || 0) <= HOSTILE_STANDING; }

  /* CLEARANCE TAKEN BACK (2026-12-26). It does not expire on a clock, so one
   * given this morning was still in hand after the reason for it had gone: a
   * torpedo into that station, an order to leave, a bounty, or a Talon traded
   * for a Capital two ports along. The port still read "cleared", held its
   * doors open, and then refused her. So it says so, once, and why, and she
   * is a ship without clearance again. Not the port she is berthed at or is
   * being carried into: that one has her, and arriveAtPort settles it.
   * Returns the ports that took it back. */
  function withdrawClearances(G, hooks) {
    var s = G && G.ship, by = G && G.sys && G.sys.byId, out = [];
    if (!s || !s.cleared || !by) return out;
    for (var k in s.cleared) {
      var port = s.cleared[k] ? by[k] : null;
      if (!port || s.docked === port.id || (s.arrival && s.arrival.port === port.id) ||
          (s.padHold && s.padHold.port === port.id)) continue;
      var no = dockRefusal(G, port);
      if (!no) continue;
      dropClearance(G, port);
      out.push(port);
      if (hooks && hooks.say) hooks.say((port.name || 'Port control') + ': "Your clearance is withdrawn." — ' + no.text, 8);
      if (hooks && hooks.sound) hooks.sound('warn');
    }
    return out;
  }

  function dropClearance(G, port) {
    delete G.ship.cleared[port.id];
    if (G.ship.lentBay === port.id) G.ship.lentBay = null;
  }

  function grantClearance(G, port, berths) {
    var k = portKey(port);
    if (!k || !G.ship) return false;
    G.ship.cleared = G.ship.cleared || {};
    G.ship.cleared[k] = true;
    /* THE HEAVY BAY, LENT (2026-11-03). Every small berth taken and the
     * heavy one free: the clearance is for that bay, and Sim.assignBerth
     * reads this to send the arrival into it. Set or cleared by every
     * grant, so it is always the last port's word. */
    G.ship.lentBay = (berths && berths.lend) ? port.id : null;
    return true;
  }

  function requestClearance(G, port, hooks, berths) {
    var k = portKey(port);
    if (!k) return { granted: false, reason: 'nobody', text: 'No one to hail.' };

    var name = port.name || 'Port control';
    var res = clearanceRefusal(G, port, berths);
    if (!res) {
      grantClearance(G, port, berths);
      var sos = !!(global.ShipSystems && global.ShipSystems.emergency(G.ship));
      res = { granted: true, reason: null, lend: !!(berths && berths.lend), emergency: sos,
              text: name + (sos
                ? ': "We read your life support failing. Emergency berth — come straight in."'
                : berths && berths.lend
                ? ': "Small berths are full. Clearance granted to the heavy bay."'
                : ': "Clearance granted. Pad is yours."') };
    }

    /* Asked again with an old yes in hand, and the answer is now no. */
    if (!res.granted && isCleared(G, port) && dockRefusal(G, port)) dropClearance(G, port);

    if (hooks && hooks.say) hooks.say(res.text, 6);
    if (hooks && hooks.sound) hooks.sound(res.granted ? 'click' : 'warn');
    return res;
  }

  /* THE PORT CALLS YOU.
   *
   * Clearance was always the same three keystrokes in the same order —
   * open comms, pick the port, ask — and the answer was yes almost every
   * time. What the ritual actually produced was not tension but a trap:
   * forget it once and you arrive unannounced, which is a fine, a standing
   * hit and a FUGITIVE flag, and a fugitive's doors do not open. A player
   * could lose an evening's work to a step that a real controller would
   * have initiated themselves.
   *
   * So a port with room hails an approaching ship and clears it. The
   * mechanic is not removed — it is inverted. It still refuses, and the
   * refusals are the interesting half: wanted here, hostile, or full. When
   * the answer would be no, this says NOTHING and returns null, leaving the
   * player to hail and hear why. Being ignored by a port is itself the
   * signal that something is wrong, and it costs no message line.
   *
   * LAUNCH IS UNCHANGED, deliberately. Asking to leave is the half with a
   * real decision in it — it is where a hold full of something is a
   * problem, and where a port can keep you sitting on the clamps. Nothing
   * about that is busywork, so nothing about it is automated.
   *
   * Returns the grant when it made one, null otherwise. */
  function autoClearance(G, port, hooks, berths) {
    if (!G || !G.ship || !port) return null;
    if (isCleared(G, port)) return null;
    if (clearanceRefusal(G, port, berths)) return null;
    if (!grantClearance(G, port, berths)) return null;
    var name = port.name || 'Port control';
    var sosA = !!(global.ShipSystems && global.ShipSystems.emergency(G.ship));
    var res = { granted: true, reason: null, auto: true, lend: !!(berths && berths.lend), emergency: sosA,
                text: sosA
                  ? name + ': "We read your life support failing. Emergency berth — come straight in."'
                  : name + ': "We have you on approach. Cleared in — ' +
                      (berths && berths.lend ? 'small berths are full, the heavy bay'
                                             : (port.surface ? 'pad' : 'berth')) + ' is yours."' };
    if (hooks && hooks.say) hooks.say(res.text, 6);
    if (hooks && hooks.sound) hooks.sound('click');
    return res;
  }

  /* Called the moment a dock or a pad landing completes. Consumes the
   * clearance if there was one, and books the offence if there was not.
   * Returns null when everything was in order. */
  function arriveAtPort(G, port, hooks, berths) {
    var k = portKey(port);
    if (!k) return null;

    /* IN DISTRESS, NOBODY BOOKS YOU (Astra, 2026-11-09): "flying in by
     * hand without getting clearance makes you a fugitive unless your ship
     * has some kind of atmosphere leak, or other failure of the life support
     * subsystem." So a failing life support (systems.js emergency) is an
     * emergency landing: no citation, no queue jump, a clearance held is
     * spent as usual, and the port says it has you. The door still has to
     * be open — a wanted pilot is refused before the clamps ever close
     * (dockRefusal), so this never launders a warrant. */
    if (global.ShipSystems && global.ShipSystems.emergency(G.ship)) {
      if (isCleared(G, port)) delete G.ship.cleared[k];
      if (hooks && hooks.say) {
        hooks.say((port.name || 'Port control') + ': "Emergency landing logged. No charge — ' +
                  'crews standing by for your air."', 7);
      }
      return { emergency: true };
    }

    var fac0 = (port.faction) || (G.sys && G.sys.factions && G.sys.factions[0] &&
                                  G.sys.factions[0].id) || 'civil';

    /* CUTTING THE LINE is a separate offence from arriving unannounced, and
       they stack. You can hold clearance granted before the port filled up and
       still be taking a berth somebody is waiting for; you can also barge in
       uncleared, which is both. Booked on the port being FULL at the moment
       the clamps close, because that is the fact that harmed anyone. */
    var jumped = null;
    /* UNLESS THE PORT SAID YES. Clearance is the port allocating a berth to
     * this ship, and the sweep never grants one while the port is full — so
     * a cleared ship arriving into a full port is a ship whose berth was
     * promised and then taken by the timetable between the hail and the
     * clamps. Charging for that is the port billing you for its own
     * overbooking, and it stacked: the fine below fires for the same
     * arrival, so one busy afternoon cost a citation AND a standing hit.
     *
     * It is not a loophole either way round. Clearance is spent on arrival,
     * so it cannot be hoarded against a rush, and it cannot be obtained
     * during one. Barging in without it at a full port is still both
     * offences, which is the case the queue is actually about.
     *
     * Found by a brand-new career: the opening berth is granted clearance a
     * few lines into newGame, and when the home port's timetable happened
     * to have all five small berths full at t=0 the first message a player
     * ever saw was being logged for taking someone's berth — over the top
     * of the line telling them which key launches. */
    if (berths && berths.full && !isCleared(G, port)) {
      jumped = bookQueueJump(G, fac0);
      if (hooks && hooks.say) {
        var pname = port.name || 'Port control';
        if (jumped.standing) {
          hooks.say(pname + ': "You took an occupied berth. That is ' + jumped.count +
                    ' now — it is going on your record." (standing ' + jumped.standing + ')', 7);
        } else {
          hooks.say(pname + ': "You took an occupied berth. Logged. ' +
                    jumped.remaining + ' more and it starts costing you."', 6);
        }
      }
      if (hooks && hooks.sound) hooks.sound('warn');
    }

    if (isCleared(G, port)) {
      delete G.ship.cleared[k];      // spent: the next visit is a new ask
      return jumped ? { queueJump: jumped } : null;
    }

    var sys = G.sys;
    var fine = UNCLEARED_FINE;
    var fac = (port.faction) || (sys && sys.factions && sys.factions[0] &&
                                 sys.factions[0].id) || 'civil';

    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + fine;
    if (global.Missions) global.Missions.bumpStanding(G, fac, -6);

    /* FUGITIVE. The money is the smaller half of this — a citation you can
     * simply not pay is not a consequence. What matters is that the
     * faction now wants you, and keeps wanting you until you settle it or
     * put a jump between yourself and them.
     *
     * Deliberately its own state rather than a number folded into
     * G.wanted: the bounty total is an accumulating score with a threshold
     * (WANTED_HUNT), and a single citation would sit harmlessly under it.
     * Fugitive is binary and immediate, which is what "you were seen
     * coming in through the back door" should feel like. */
    G.fugitive = {
      faction: fac,
      amount: fine,
      port: port.name || 'a port',
      sinceT: G.t
    };

    var name = port.name || 'Port control';
    if (hooks && hooks.say) {
      hooks.say(name + ': "Unannounced arrival. ' + fine +
                ' cr and you are logged FUGITIVE until it is settled."', 7);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
    return { fine: fine, faction: fac, fugitive: true, queueJump: jumped };
  }

  /* ---- launch clearance --------------------------------------------------
   * Getting OUT is its own request. Docking clearance is spent the moment
   * you arrive, and a port that has you sitting in a hangar behind closed
   * doors is entitled to an opinion about when those doors open again —
   * particularly if you have collected a bounty since you landed.
   *
   * Kept separate from `ship.cleared` rather than reusing it: the two are
   * asked for at different times, refused for different reasons, and
   * conflating them would mean a docking clearance quietly doubling as
   * permission to leave. */
  function requestLaunch(G, port, hooks) {
    var k = portKey(port);
    if (!k) return { granted: false, reason: 'nobody', text: 'No one to hail.' };
    var name = port.name || 'Port control';
    var fac = port.faction || 'civil';
    var res;

    if (wantedHere(G, fac)) {
      /* The doors are the point. Somewhere you have to answer for it is
       * exactly where a warrant should catch up with you. */
      res = { granted: false, reason: 'wanted',
              text: name + ': "Launch DENIED. You are wanted here — settle it first."' };
    } else if (((G.standing || {})[fac] || 0) <= HOSTILE_STANDING) {
      res = { granted: false, reason: 'hostile',
              text: name + ': "Launch DENIED. Wait for an escort."' };
    } else {
      G.ship.launchOk = k;
      res = { granted: true, reason: null,
              text: name + ': "Launch approved. Pad rising, doors opening."' };
    }
    if (hooks && hooks.say) hooks.say(res.text, 6);
    if (hooks && hooks.sound) hooks.sound(res.granted ? 'click' : 'warn');
    return res;
  }

  function launchCleared(G, port) {
    var k = portKey(port);
    return !!(k && G.ship && G.ship.launchOk === k);
  }

  /* Spent on the way out, the same way docking clearance is spent on the
   * way in — so coming back needs a fresh ask in both directions. */
  function spendLaunch(G) {
    if (G.ship) G.ship.launchOk = null;
  }

  /* Should this port's shaft doors be standing open right now?
   *
   * It reduces to "does the player hold a live permission for this port",
   * because both permissions are SPENT at the moment they are used:
   * docking clearance is consumed by arriveAtPort, launch clearance by
   * undocking. So the doors open when you are told to come ahead, shut
   * behind you once you are down, open again when you are cleared to
   * leave, and shut behind you once you are out — without any of that
   * being sequenced anywhere. The renderer only has to ease toward it.
   *
   * Lives here rather than in the renderer because it is a fact about the
   * world that the tests can ask about without a canvas. */
  function doorsOpen(G, port) {
    if (!port || !port.surface) return false;
    /* A BREACH IS A THIRD LIVE PERMISSION, and adding it here rather than in
     * the renderer is the whole integration. `ref/PORT-MODELS.md`: "a breach
     * grants the same command set a clearance does". It does not defeat the
     * interlocks, because those are mechanical — the car still cannot come
     * flush while the leaves are shut, and the arrival rail drives the gate
     * poses off which leg it is on, not off who is allowed to be there. */
    return isCleared(G, port) || launchCleared(G, port) || breachedHere(G, port);
  }

  /* ---- BREAKING INTO THE CABINET ----------------------------------------
   * Faction standing decides the odds of being GRANTED clearance. It has no
   * bearing whatever on whether the cabinet can be TAKEN — that is the point
   * of the thing standing outside on the rock where anyone can land beside
   * it, and it is the smuggler's route into a port that will never clear
   * them. A ship the whole sector wants can still get through the door.
   *
   * What it costs: the attempt is loud. `alarmOnFail` books the offence
   * against the port's owner, so a failed run at a well-run port turns a
   * closed door into a bounty, and the same doors are then shut to you by
   * `dockRefused` for a reason you brought on yourself.
   *
   * THE ROLL IS ALLOWED TO BE UNREPEATABLE. Doctrine 1 forbids Math.random
   * in generation and in anything the player can revisit — the cabinet's
   * difficulty is derived and stable, and is the part that must not move.
   * Whether this particular attempt beat it is an in-the-moment die roll,
   * the same class as a customs search or a witness deciding to talk. */

  var HACK_COOLDOWN = 45;        // s of sim time before the panel will retry
  var HACK_TOOL = 'breaker';     // the fitted module that makes it possible
  var HACK_SKILL = 0.30;         // what a bare attempt is worth without one

  function breachedHere(G, port) {
    var k = portKey(port);
    return !!(k && G.ship && G.ship.breached && G.ship.breached[k]);
  }

  /* How good the ship is at this: the best `breach` rating among the fitted
   * equipment, or the bare-hands figure.
   *
   * READ OFF A FIELD RATHER THAN AN ID so that adding the module later is a
   * data change and not a code change — the same reason `vsShield` lives on
   * the gun and not in a table of gun names.
   *
   * HONEST NOTE: nothing in EQUIPMENT carries `breach` yet, so today every
   * attempt is the bare 0.30 and this loop always falls through. That makes
   * the module the next thing this mechanic wants, and it is deliberately
   * NOT being added in the same pass as the shop catalogue it would have to
   * be priced and stocked into. Against a backwater at difficulty 0.15 the
   * bare odds are 0.30/(0.30+0.15) = 67%; against a core world at 0.90 they
   * are 25%. So the mechanic is playable without the module and clearly
   * better with it, which is the shape it should have had anyway. */
  function breakerRating(ship) {
    var best = HACK_SKILL;
    if (!ship) return best;
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      var b = list[i].item && list[i].item.breach;
      if (typeof b === 'number' && b > best) best = b;
    }
    return best;
  }

  /* A breach lasts while you are here and is forgotten when you leave, the
   * same way active pursuit ends at the system boundary. Called from
   * fleeSystem's neighbourhood rather than kept forever, because a port
   * whose lock you broke once is not a port you own. */
  function clearBreaches(G) {
    if (G.ship) G.ship.breached = {};
  }

  /* Returns { ok, reason, text, alarm } and never throws. The text is what
   * the attempt looks like from the cockpit, because a refusal whose reason
   * the player cannot read is indistinguishable from a bug. */
  function hackControl(G, port, hooks, t) {
    var name = (port && port.name) || 'the port';
    var k = portKey(port);
    var Gen = global.Gen, Sim = global.Sim;

    if (!k || !port || !port.surface) {
      return say0(hooks, { ok: false, reason: 'nothing',
        text: 'Nothing here answers to a ground channel.' });
    }
    var c = Gen && Gen.controlFor ? Gen.controlFor(port, G.sys) : null;
    if (!c) {
      return say0(hooks, { ok: false, reason: 'nothing',
        text: name + ' has no ground control cabinet.' });
    }
    if (breachedHere(G, port)) {
      return say0(hooks, { ok: true, reason: 'already',
        text: name + ' control is already yours.' });
    }
    /* ALREADY CLEARED IS A REFUSAL, and a deliberate one. Breaking into a
     * door that is standing open for you is not a shortcut, it is a crime
     * with no upside — and letting it succeed silently would teach the
     * player that hacking is simply what you do at every port. */
    if (isCleared(G, port)) {
      return say0(hooks, { ok: false, reason: 'cleared',
        text: name + ': you already hold clearance. Nothing to break.' });
    }
    if (Sim && Sim.controlInRange &&
        !Sim.controlInRange(G.ship, port, G.sys, t || G.t)) {
      return say0(hooks, { ok: false, reason: 'range',
        text: 'Out of range of ' + name + ' control. Set down beside the cabinet.' });
    }
    var until = (G.ship && G.ship.hackAfter) || 0;
    if ((t || G.t) < until) {
      return say0(hooks, { ok: false, reason: 'cooldown',
        text: name + ' control has locked its panel. Wait ' +
              fmtWait(until - (t || G.t)) + '.' });
    }

    /* The tool matters more than the pilot. Without a breaker fitted this is
     * a long shot at anything but a backwater, which is what makes the module
     * worth buying rather than a tax on wanting to use the mechanic. */
    var tool = breakerRating(G.ship);
    var diff = c.security.hackDifficulty;
    var odds = Math.max(0.02, Math.min(0.97, tool / (tool + diff)));

    if (G.ship) G.ship.hackAfter = (t || G.t) + HACK_COOLDOWN;

    if (Math.random() < odds) {
      G.ship.breached = G.ship.breached || {};
      G.ship.breached[k] = true;
      return say0(hooks, { ok: true, reason: null, alarm: false,
        text: name + ' control: PANEL OPEN. Doors answering.' }, 'click');
    }

    /* Failed, and heard. The offence is booked against the owner rather than
     * the generic civil authority: you broke into THEIR cabinet. */
    var res = { ok: false, reason: 'failed', alarm: true,
      text: name + ' control: ACCESS REFUSED — alarm tripped.' };
    if (c.security.alarmOnFail) {
      var fac = c.security.owner ||
                (G.sys && G.sys.factions && G.sys.factions[0] &&
                 G.sys.factions[0].id) || 'civil';
      G.wanted = G.wanted || {};
      G.wanted[fac] = (G.wanted[fac] || 0) + BREACH_FINE;
      if (global.Missions) global.Missions.bumpStanding(G, fac, -8);
    }
    return say0(hooks, res, 'warn');
  }

  var BREACH_FINE = 350;

  function say0(hooks, res, snd) {
    if (hooks && hooks.say) hooks.say(res.text, 6);
    if (hooks && hooks.sound) hooks.sound(snd || (res.ok ? 'click' : 'warn'));
    return res;
  }

  /* ---- fugitive status --------------------------------------------------
   * Two ways out, and only two: pay what you owe, or leave. Leaving is not
   * a loophole — it is the same bargain the whole crime system runs on,
   * where a jump buys you distance from people who care and nothing else.
   * The bounty itself stays on the books; it is the ACTIVE pursuit that
   * ends at the system boundary. */

  function isFugitive(G, faction) {
    if (!G.fugitive) return false;
    return faction ? G.fugitive.faction === faction : true;
  }

  /* Settle it. Costs the citation plus the same processing every bounty
   * pays, and can only be done somewhere that will still talk to you. */
  function payFugitive(G) {
    if (!G.fugitive) return 0;
    var fac = G.fugitive.faction;
    var owed = (G.wanted || {})[fac] || G.fugitive.amount;
    var cost = Math.round(owed * 1.2);
    if (G.ship.credits < cost) return -cost;
    G.ship.credits -= cost;
    if (G.wanted) delete G.wanted[fac];
    G.fugitive = null;
    jot(G, 'law', 'Turned yourself in to ' + facName(G, fac) + ' and paid ' + cost + ' cr');
    return cost;
  }

  /* Called from the jump. Escaping clears the pursuit, not the record. */
  function fleeSystem(G) {
    var was = G.fugitive;
    G.fugitive = null;
    return was;
  }

  /* Clearances are local to a system and do not survive leaving it. Called
   * from the jump, alongside everything else that gets reset there. */
  function clearAllClearances(G) {
    if (G && G.ship) G.ship.cleared = {};
    /* AND THE BREACHES, for the same reason and on the same trip. A panel
     * you forced is local to the system you forced it in — a port whose lock
     * you broke once is not a port you own, and carrying breaches across a
     * jump would quietly turn one good roll into permanent access to a
     * station you are still wanted at. The cooldown goes too: it is a panel
     * locking you out, not something you carry. */
    if (G && G.ship) { G.ship.breached = {}; G.ship.hackAfter = 0; }
  }

  /* ---- shooting --------------------------------------------------------- */

  /* Everything the player's guns could currently hit: live encounter ships
   * plus rail traffic (which gets lifted the moment it is actually hit). */
  function targetsInRange(sys, G, t, range) {
    var Sim = global.Sim;
    var out = [];
    var ships = Sim.shipsAll(sys, t);
    for (var i = 0; i < ships.length; i++) {
      var s = ships[i];
      if (s.route && s.route.suppressed) continue;
      /* A ship on your own wing is not something your guns stop at: the
       * shot goes by her to what it was aimed at (wing.js, 2026-12-23).
       * Nor is the pod of a ship of yours (shippod.js, 2026-12-28). */
      if (s.spec && (s.spec.follower || s.spec.pod)) continue;
      var d = V.dist(s.pos, G.ship.pos);
      if (d < range) out.push({ state: s, range: d });
    }
    return out;
  }

  /* `widen` multiplies the aiming cone (a marksman's, crew.js gunnery);
   * optional, so every older caller keeps the old cone. */
  function coneHit(from, fwd, target, range, dist, widen) {
    if (dist > range || dist < 1e-6) return false;
    var dir = V.scale(V.sub(target, from), 1 / dist);
    var dot = V.dot(fwd, dir);
    return dot > Math.cos(AIM_CONE * (widen || 1) + Math.atan2(0.08, dist));
  }

  /* ---- fire groups --------------------------------------------------------
   * A hull with three hardpoints is not three guns, it is a LOADOUT, and the
   * shield model is what makes that a decision: a beam strips a shield and
   * struggles with armour, a pulse is the reverse. Carrying both is the
   * intended answer, so both have to be reachable inside the same fight
   * without opening a menu.
   *
   * Two groups, two SEPARATE triggers — not one trigger and a cycle key.
   * The whole point is to switch mid-burst, and a mode whose state you have
   * to remember is a mode you will get wrong while somebody is shooting at
   * you. A is the default for everything, so a ship that has never been to
   * the yard still fires all of it on the first trigger anyone finds.
   *
   * Membership is stored per SLOT KEY rather than per weapon id, because two
   * of the same gun in different hardpoints is exactly the case that wants
   * them split — and the id cannot tell them apart. */
  function groupMap(ship) {
    if (!ship.groups || typeof ship.groups !== 'object') ship.groups = {};
    return ship.groups;
  }

  function groupOf(ship, key) {
    return groupMap(ship)[key] === 'b' ? 'b' : 'a';
  }

  function setGroup(ship, key, g) {
    groupMap(ship)[key] = (g === 'b') ? 'b' : 'a';
    return groupOf(ship, key);
  }

  function toggleGroup(ship, key) {
    return setGroup(ship, key, groupOf(ship, key) === 'a' ? 'b' : 'a');
  }

  function gunsInGroup(ship, group) {
    var want = (group === 'b') ? 'b' : 'a';
    var list = fittedList(ship), out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.type !== 'hardpoint' || e.item.kind !== 'gun') continue;
      if (groupOf(ship, e.key) === want) out.push(e);
    }
    return out;
  }

  /* ---- where a beam actually comes from ----------------------------------
   * A beam used to be drawn from `ship.pos`, and in the cockpit that is
   * EIGHT CENTIMETRES BEHIND THE PILOT'S EYE (render.js EYE_FWD, with the
   * hull authored around the seat). Projecting a point that close to the
   * camera divides by a depth of roughly zero, so the origin flew off toward
   * infinity and the beam swept in sideways from the edge of the canopy.
   * From outside it merely looked like it left the middle of the hull, which
   * is why this survived as long as it did.
   *
   * So a muzzle is a real place on the hull, given in the SHIP'S OWN AXES
   * (x right, y up, z forward) in km. Two things follow:
   *
   *   - It is ahead of the eye, so it projects sanely from the seat.
   *   - It is an OFFSET, not a world point, so the renderer resolves it
   *     against the ship's CURRENT attitude every frame. The old frozen
   *     world point detached visibly — at 5.5 km/s the ship travels half a
   *     kilometre during a beam's 90 ms life and the beam stayed behind.
   *
   * Hardpoints alternate starboard and port and step outboard in pairs, so a
   * group firing together visibly converges on the target instead of drawing
   * one line several times over. The spread scales with the hull, cube root
   * because mass goes as volume — a Mule's guns sit wider than a Dart's.
   *
   * The LENGTH does not scale with tonnage, and that is deliberate rather
   * than lazy: render.js draws every hull at one SHIP_LEN, so stretching the
   * muzzles to match a Mule's tonnage would hang them off a hull that is not
   * there.
   *
   * IT DOES FOLLOW THE RENDERER, though, which it did not use to. This was a
   * second copy of SHIP_LEN written out as a number with a comment pointing
   * at the first one — the exact duplicate-constant trap CLAUDE.md warns
   * about, and a live one: change the drawn hull length and every beam in
   * the game would leave from a point on a ship that is no longer there.
   * Read through `global.Render` at call time rather than bound at load,
   * because combat.js loads before render.js does (index.html's order), the
   * same reach generate.js makes for the port library. */
  /* These four were MEASURED by looking at it, not chosen on paper, and the
   * first set was wrong in a way only the seat could show. A muzzle 1.6 m
   * off the axis and 5.5 m ahead subtends 16 degrees from the pilot's eye —
   * against a 68-degree canopy that put the beam's origin a quarter of the
   * screen off-centre, so the shot still read as a slash across the view
   * rather than as two guns converging ahead of the nose.
   *
   * Further forward and closer in fixes it by arithmetic: 1.0 m out at 8.5 m
   * ahead is under 7 degrees, which sits just inside the canopy sill where
   * a gun on a small ship actually looks like it is. The guns are still far
   * enough apart to read as separate weapons converging, which is the whole
   * reason they are offset at all. */
  /* This ship's length (2026-10-25: a Capital is 250 m and a Carrier 300 m,
   * Render.hullLength; everything else SHIP_LEN). With no ship, the fleet's. */
  function hullLen(ship) {
    var R = global.Render;
    if (R && R.hullLength && ship) return R.hullLength(ship);
    return (R && R.SHIP_LEN) || 0.010;
  }
  var MUZZLE_FWD = 0.85;       // of hull length, ahead of the origin: the nose
  var MUZZLE_DOWN = 0.06;      // and slightly under the axis, where guns hang
  var MUZZLE_SPREAD = 0.10;    // half-span of the innermost pair

  /* Which hardpoint this is, counted in slot order — the same stable order
   * every fit is keyed against, so a gun does not change muzzle because
   * something was sold out of another slot. */
  function hardpointIndex(ship, key) {
    var keys = slotKeys(ship), n = 0;
    for (var i = 0; i < keys.length; i++) {
      if (slotType(keys[i]) !== 'hardpoint') continue;
      if (keys[i] === key) return n;
      n++;
    }
    return 0;
  }

  function muzzleOf(ship, key) {
    var n = hardpointIndex(ship, key);

    /* THE ART IS THE AUTHORITY. Every armed model carries a `laserEmitter`
     * node at the tip of each barrel, and glb2hulls now records them, so ask
     * the renderer where the guns on this hull actually are rather than
     * guessing. On the courier that is a symmetric pair of CHIN guns at the
     * nose, 81 cm under the axis — under the console, which is exactly where
     * a beam should appear to come from when you are sitting behind it, and
     * a place no set of hand-tuned constants was going to find by itself.
     *
     * More hardpoints than modelled guns is not an error: a Peregrine has
     * three and the courier hull has two barrels. The extra ones wrap round
     * and are nudged outboard, so they still read as separate weapons rather
     * than as two beams drawn exactly on top of each other. */
    /* THE GUN ON THAT HARDPOINT (2026-11-09). Each hardpoint now carries
     * its fitted weapon's own model (render.js armedMesh), so the shot
     * leaves that model's barrel: first barrel of a twin, the fork's tip of
     * a pion gun. It is measured off this ship's hull, not the courier's,
     * which the old line below still assumed every player was flying. */
    var own = (global.Render && global.Render.shipMuzzlesFor) ? global.Render.shipMuzzlesFor(ship) : null;
    if (own && own[n] && own[n].length) {
      var om = own[n][0], oks = hullLen(ship) / hullLen();
      return { r: om.r * oks, u: om.u * oks, f: om.f * oks };
    }
    var real = (global.Render && global.Render.shipMuzzles) ? global.Render.shipMuzzles() : null;
    if (real && real.length) {
      var m = real[n % real.length];
      var wrap = Math.floor(n / real.length);
      /* Measured on a hull drawn at SHIP_LEN; a longer one carries them out
       * to its own nose. */
      var ks = hullLen(ship) / hullLen();
      if (!wrap) return { r: m.r * ks, u: m.u * ks, f: m.f * ks };
      return { r: m.r * (1 + 0.5 * wrap) * ks, u: m.u * ks, f: m.f * ks };
    }

    /* Fallback, for a hull whose model carries no guns — capitals and
     * escape pods today — and for any headless context with no renderer.
     * Derived from the hull rather than typed in: heavier is wider, cube
     * root because mass goes as volume. */
    var h = hullOf(ship);
    var girth = Math.min(1.5, Math.pow(((h && h.dryMass) || 42) / 42, 1 / 3));
    var side = (n % 2) ? -1 : 1;              // starboard first, then port
    var rank = 1 + Math.floor(n / 2) * 0.7;   // stepping outboard in pairs
    var len = hullLen(ship);
    return { r: side * len * MUZZLE_SPREAD * girth * rank,
             u: -len * MUZZLE_DOWN,
             f: len * MUZZLE_FWD };
  }

  /* THE CANNON'S CAPACITORS (2026-10-18). For every fitted gun that glows
   * through its cooldown (the mining laser cannon), how hot it still is:
   * 1 the instant it fires, fading to 0 when it is ready again - read off
   * the same G.gunCool the trigger obeys, so the glow cannot disagree with
   * whether the gun will fire. One answer for the hull mount, the cockpit
   * capacitor bank and the HUD bar. */
  function cannonGlow(G, t) {
    var out = [];
    if (!G || !G.ship) return out;
    var list = fittedList(G.ship), cools = G.gunCool || {};
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e.item.cooldownGlow) continue;
      var k = ((cools[e.key] || 0) - t) / (e.item.cooldown || 1);
      out.push({ key: e.key, k: Math.max(0, Math.min(1, k)), cooldown: e.item.cooldown,
                 muzzle: muzzleWorld(G.ship, muzzleOf(G.ship, e.key)) });
    }
    return out;
  }

  function muzzleWorld(ship, mz) {
    var p = V.clone(ship.pos);
    p = V.addScaled(p, ship.right, mz.r);
    p = V.addScaled(p, ship.up, mz.u);
    return V.addScaled(p, ship.fwd, mz.f);
  }

  /* One emitter, one shot. Split out of fireGun because a group fires
   * several of these in the same frame, and each one draws its own beam and
   * rolls its own range falloff — a group is not one bigger gun. */
  function fireOne(sys, G, t, gun, key, hooks) {
    var s = G.ship;
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    /* A slug is not hitscan: it leaves the muzzle and flies (massdriver.js). */
    if (gun.kinetic) {
      if (!global.MassDriver) return null;
      var sl = global.MassDriver.fire(sys, G, t, gun, muzzleWorld(s, muzzleOf(s, key)), hooks);
      if (sl) addHeat(G, (gun.heat || 0) * (gun.cooldown || 0));
      return null;
    }

    /* The muzzle moves where the beam is DRAWN from and nothing else. The
     * hit test below still runs from the ship's origin down its own nose,
     * because five metres of offset is meaningless against a 22 km envelope
     * and pretending otherwise would make each hardpoint a slightly
     * different weapon for no gain anybody could perceive. */
    var mz = muzzleOf(s, key);
    var beamEnd = V.addScaled(muzzleWorld(s, mz), s.fwd, gun.range);
    var hit = null, hitDist = Infinity;
    /* Who is at the gunnery console (crew.js, 2026-10-25): a marksman
     * widens the cone and hits harder, a cool hand takes heat off. */
    var gy = gunneryOf(s);
    /* Warm guns (slice 5): a navy officer questioning you about a platform
     * asks when you last fired, and the emitters answer for you. A mining
     * laser does not count: it cuts rock, and its log says so. */
    if (!gun.mining) G.lastFiredAt = t;
    var cands = targetsInRange(sys, G, t, gun.range + 1);
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (coneHit(s.pos, s.fwd, c.state.pos, gun.range, c.range, gy.coneMul) && c.range < hitDist) {
        hit = c.state; hitDist = c.range;
      }
    }

    /* A STATION STOPS A SHOT (scars.js, 2026-11-20). Whatever port is
     * nearer down the nose than the ship you were aiming at takes it: the
     * beam ends on its plating, which heats and in the end opens. */
    var portHit = portOnRay(sys, G, t, s.pos, s.fwd, gun.range);
    if (portHit && portHit.dist < hitDist) { hit = null; hitDist = portHit.dist; }
    else portHit = null;
    /* And a defence platform (milsats.js), the same way. */
    var platHit = api.platformOnRay ? api.platformOnRay(sys, G, t, s.pos, s.fwd, gun.range) : null;
    if (platHit && platHit.dist < hitDist) { hit = null; portHit = null; hitDist = platHit.dist; }
    else platHit = null;

    /* A MINING LASER STOPS ON ROCK (mining.js). Whatever rock is nearer
     * than the ship it would have hit takes the shot instead, and the beam
     * is drawn to the face being cut. */
    /* WHAT IT ENDED ON IS MOVING (2026-12-12). Astra, cutting a Trojan from
     * outside: the beams left the nose and fanned away astern to sparks in
     * empty space. The end on a rock, a station or a platform was kept as
     * the world point it struck - and that rock is doing 14 km/s round its
     * star, so a beam 0.4 s old ended nearly six kilometres behind the face
     * it was cutting. The comment below has said "both ends are live" since
     * the muzzle was fixed; this end was not. `endVel` is the struck
     * thing's velocity, and the renderer carries the point along with it
     * (main.js drawCombatFx). With no better answer it is the shooter's
     * own, which is right for anything she is holding station on. */
    var rockEnd = null, endVel = null;
    if (gun.mining && global.Mining) {
      var mc = global.Mining.cut(sys, G, t, gun, hitDist, hooks);
      if (mc && mc.refused && hooks && hooks.say && !(t - (G.cutHeldAt === undefined ? -1e9 : G.cutHeldAt) < 4)) {
        G.cutHeldAt = t;                           // said once in a while, not once a pulse
        hooks.say('The laser will not cut that rock  -  ' + mc.refused, 4);
      }
      if (mc) { rockEnd = mc.end; endVel = mc.rock && mc.rock.vel; hit = null; portHit = null; platHit = null; }
    }
    if (platHit) {
      rockEnd = platHit.point;
      endVel = (platHit.plat && platHit.plat.vel) || (platHit.sat && platHit.sat.vel) || null;
      api.platformStruck(sys, G, t, platHit, damageAtRange(gun, platHit.dist) * gy.dmgMul, hooks);
    }
    if (portHit) {
      rockEnd = portHit.point;
      endVel = (global.Sim && portHit.port) ? global.Sim.bodyState(portHit.port, sys, t).vel : null;
      stationStruck(sys, G, t, portHit, damageAtRange(gun, portHit.dist) * gy.dmgMul, hooks);
    }

    /* BOTH ENDS ARE LIVE, and that is not a refinement — it is the whole
     * correctness condition. Tracking the muzzle while leaving the far end
     * frozen where it was fired makes every beam still on screen stretch
     * into a ray as the ship flies on, and at 25x warp — where a 90 ms beam
     * spans three hundred kilometres of travel — the screen fills with a
     * fan of them. Freezing both ends instead is the old bug: the beam is
     * left behind the ship rather than leaving it.
     *
     * So: `muzzle` is an offset in the ship's axes, and the far end is
     * either the TARGET (resolved from its live position, so the line
     * follows what you are shooting) or simply `range` down the current
     * nose. `from` and `to` stay as the world points at the instant of
     * firing, for anything that wants a straight answer and as the fallback
     * once a target stops existing. */
    /* `variety` and `born` are for the renderer: a pulse is drawn as a bolt
     * that travels, an intermittent as a burst of them, a beam as a solid glowing
     * line (main.js drawCombatFx, 2026-11-01).
     * THE TRACER IS THE ONLY THING THAT MOVES. The weapon is still hitscan
     * and the damage above has already landed — a beam at combat ranges is
     * instantaneous and this game's whole weapon design rests on that, so
     * putting travel time in the picture must not put any in the physics.
     * The tracer is slow because a shot you cannot see is a shot that reads
     * as a broken gun, not because the shot is slow. */
    (G.beams = G.beams || []).push({
      from: muzzleWorld(s, mz), muzzle: mz, fromShip: true,
      to: hit ? V.clone(hit.pos) : (rockEnd || beamEnd),
      target: hit || (rockEnd ? { pos: rockEnd, rock: true, vel: V.clone(endVel || s.vel), t0: t } : null), range: gun.range,
      variety: gun.variety || 'pulse', side: mz.r < 0 ? -1 : 1,
      color: gun.color, born: now, until: now + (gun.variety === 'beam' ? BEAM_FX_S : SHOT_FX_S),
      /* WHOSE GUN, TO LOOK AT (shotlook.js, 2026-12-31): the particle's own
       * shape, and `falloff` over `reach` - how much of this gun's range the
       * shot covered - so the tracer dims down its run by exactly what
       * damageAtRange took off the hit. Three more fields the renderer reads
       * and nothing else does. */
      look: global.ShotLook ? global.ShotLook.id(gun) : '',
      falloff: gun.falloff || 0,
      reach: gun.range > 0 ? Math.min(1, (hitDist < Infinity ? hitDist : gun.range) / gun.range) : 0
    });

    /* The hull pays for the shot, and this is the line that finally gives
     * the heat sink something to absorb — the rack, the charges and addHeat
     * have all been built and tested with nothing generating heat.
     *
     * `heat` is a SUSTAINED rate in units per second, so one shot is worth
     * heat x cooldown. A weapon held down then costs exactly its catalogue
     * figure and a weapon fired in taps costs proportionally less, with no
     * second number to keep in step with the first. It is also what "apply
     * beam damage per tick, not per shot" means on the heat side: a beam is
     * already modelled as a very short cooldown, so its per-tick share falls
     * out of the same arithmetic.
     *
     * Through addHeat rather than ship.heat, so a live sink takes its cut
     * and the gun code never has to know sinks exist. */
    addHeat(G, (gun.heat || 0) * (gun.cooldown || 0) * gy.heatMul);

    if (!hit) return null;
    var spec = hit.spec || liftTrader(sys, hit, t);
    /* The particle decides what actually arrives. A photon delivers its
     * whole load at any range it can reach; a pion that connects at the
     * edge of its envelope is barely worth the power it drew. */
    /* The gun goes through as the delivery, which is what finally makes
     * `vsShield` and `vsHull` mean something, and the muzzle goes through as
     * the direction so the flare lands on the side you actually shot. */
    if (spec) {
      /* And the weapons pips (systems.js): up to 28% harder at four. */
      var wdm = global.ShipSystems ? global.ShipSystems.weaponDamage(s) : 1;
      damageNpc(sys, G, spec, damageAtRange(gun, hitDist) * gy.dmgMul * wdm, t, hooks,
                gun, muzzleWorld(s, mz));
    }
    return spec;
  }

  /* Cooldowns run on SIM time. In a real fight warp is pinned to 1x and the
   * two clocks agree; everywhere else — scripted playtests, any future warp
   * shenanigans — the weapon belongs to the world it fires in, not to the
   * wall clock. The BEAM's fade stays on real time, because a flash is for
   * the player's eyes.
   *
   * A cooldown is per SLOT, not per ship. Two guns in one group are two
   * triggers pulled at once; sharing one cooldown would have made a second
   * gun do nothing at all, which is the fitting equivalent of selling
   * somebody a module that silently has no effect. */
  function fireGroup(sys, G, t, group, hooks) {
    var s = G.ship;
    if (s.docked || s.landed) return 0;

    /* NOT UNDER TIME COMPRESSION. Cooldowns run on sim time — deliberately,
     * so a weapon belongs to the world it fires in — which at 500x means
     * every gun cycles every frame: sixty shots a second of real time, a
     * hull cooked in an instant, and five stale beams on screen at once
     * because each one lives 90 ms of REAL time while the ship crosses
     * three hundred kilometres. It also cannot be aimed: the cone test runs
     * against targets that jump hundreds of km between frames, so a hit is
     * luck rather than skill.
     *
     * The file already says "in a real fight warp is pinned to 1x". This is
     * that sentence enforced rather than assumed, and it is a refusal with
     * a reason rather than a trigger that quietly does something absurd. */
    if (G.warpIndex > 0) {
      if (hooks && hooks.say && t >= (G.warpFireAt || -Infinity) + 4) {
        G.warpFireAt = t;
        hooks.say('Not under time compression — press , to drop to 1x', 4);
      }
      return 0;
    }

    var guns = gunsInGroup(s, group);
    if (!guns.length) {
      /* Refusals carry reasons. Group B is empty on every ship that has
       * never been to the yard, and a trigger that does nothing at all is
       * indistinguishable from a broken trigger. Rate-limited because this
       * arrives from a key the player is HOLDING DOWN. */
      if (hooks && hooks.say && t >= (G.emptyGroupAt || -Infinity) + 4) {
        G.emptyGroupAt = t;
        hooks.say(fittedList(s).length
          ? 'Fire group ' + String(group).toUpperCase() +
            ' is empty — assign a gun to it on F5 (click the gun)'
          : 'No guns fitted', 4);
      }
      return 0;
    }

    var cools = G.gunCool = G.gunCool || {};
    var fired = 0, lasers = 0;
    /* What was heard this volley, one entry per KIND of gun (below). */
    var heard = [];
    /* OVER BUDGET (2026-10-25). The yard never lets you fit past the
     * reactor, but a cool hand's saving counts there (crew.js gunnery), so
     * paying one off can leave a ship drawing more than she makes. Nothing
     * is taken off her: the guns share what there is, and cycle slower in
     * proportion — 20% over, a fifth slower. */
    var fsum = fitSummary(s);
    var brown = (fsum.powerCap > 0 && fsum.powerFree < 0) ? fsum.powerUsed / fsum.powerCap : 1;
    if (brown > 1 && hooks && hooks.say && t >= (G.brownAt || -Infinity) + 8) {
      G.brownAt = t;
      hooks.say('Reactor over budget by ' + (-fsum.powerFree).toFixed(1) + ' MW — guns cycling slow', 4);
    }
    /* AND WHAT THE WEAPONS CHANNEL IS GETTING (systems.js, 2026-11-09):
     * pips and the weapons system's own health. Exactly 1 for a whole ship
     * on balanced power, so nothing changes until somebody moves a pip or
     * something breaks. */
    var SSy = global.ShipSystems;
    var wrate = SSy ? Math.max(0.1, SSy.weaponRate(s)) : 1;
    for (var i = 0; i < guns.length; i++) {
      var e = guns[i];
      if (t < (cools[e.key] || 0)) continue;
      cools[e.key] = t + e.item.cooldown * brown / wrate;
      /* A gun firing from behind a panel opens it (HOLD INTO A HARDPOINT). */
      if (isHiddenKey(s, e.key)) exposeHidden(sys, G, t, hooks);

      /* A salvaged emitter that fails to cycle.
       *
       * The cooldown is set BEFORE this test and the heat is spent below,
       * which is the entire punishment and it is the right one: the
       * capacitor charged, dumped into the housing, and no light came out.
       * You lose the shot and the second you were going to fire it in.
       * Taking the heat as well is what stops "it misfired" from being a
       * free pause in an overheating fight.
       *
       * A live die roll, not a hash, and deliberately so. The seeded-
       * generation doctrine governs what the WORLD is — a pirate's hold,
       * a system's government, where a vineyard grows. It does not govern
       * whether a bad capacitor holds this particular time, which is
       * exactly the class of in-the-moment roll the project already
       * accepts alongside a customs search and an NPC's shot connecting. */
      if (e.item.misfire && Math.random() < e.item.misfire) {
        addHeat(G, (e.item.heat || 0) * (e.item.cooldown || 0));
        if (hooks && hooks.say && t >= (G.misfireAt || -Infinity) + 3) {
          G.misfireAt = t;
          hooks.say(e.item.name.toUpperCase() + ' FAILED TO CYCLE', 2.5);
        }
        if (hooks && hooks.sound) { hooks.sound('warn'); hooks.sound('fizzle'); }
        /* AND IT IS SEEN NOT TO (2026-12-31): a spray of sparks off the
         * housing and no bolt. Until now a misfire was a line of text and a
         * beep, on a gun whose whole character is that it lets you down. */
        fizzleFx(G, s, e.item, e.key);
        continue;
      }

      fireOne(sys, G, t, e.item, e.key, hooks);
      fired++;
      if (!e.item.kinetic) {                   // a driver makes its own report
        lasers++;
        var lk = (global.ShotLook ? global.ShotLook.id(e.item) : '') + '|' + (e.item.variety || 'pulse');
        if (heard.indexOf(lk) < 0) heard.push(lk);
      }
      breakCover(G, t);
    }
    /* One report for the volley. Three emitters cycling together should
     * sound like a ship firing, not like three ships.
     *
     * ONE PER KIND OF GUN (2026-12-31, shotlook.js). It was one sawtooth for
     * any laser at all. Now each particle has its own voice and each delivery
     * its own rhythm, so a mixed group is heard as what it is - the photon's
     * note over the pion's thump - while three of the SAME gun are still one
     * report. Capped, because a capital's worth of hardpoints is still one
     * ship firing. */
    if (lasers && hooks && hooks.sound) {
      for (var hi = 0; hi < heard.length && hi < MAX_VOLLEY_VOICES; hi++) {
        var hp = heard[hi].split('|');
        hooks.sound('shot', { look: hp[0], variety: hp[1] });
      }
    }
    return fired;
  }

  var MAX_VOLLEY_VOICES = 3;
  /* A misfire's picture: an fx with no run, which the renderer draws as
   * sparks at the muzzle (main.js drawCombatFx, `fizzle`). */
  var FIZZLE_FX_S = 0.4;
  function fizzleFx(G, s, item, key) {
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    var mz = muzzleOf(s, key);
    var at = muzzleWorld(s, mz);
    (G.beams = G.beams || []).push({
      from: at, muzzle: mz, fromShip: true, to: at, target: null, range: 0,
      variety: 'fizzle', side: mz.r < 0 ? -1 : 1, color: item.color,
      born: now, until: now + FIZZLE_FX_S, look: global.ShotLook ? global.ShotLook.id(item) : ''
    });
  }

  /* Everything written before groups existed pulls the primary trigger. */
  function fireGun(sys, G, t, hooks) { return fireGroup(sys, G, t, 'a', hooks); }

  /* The turret. Buyable disinterest: it picks the nearest thing that is
   * actively hostile and keeps hitting it, all round, no aiming, which is
   * exactly what you paid 5,600 credits not to have to do. */
  /* How long the mount takes to come round, at full crewing. A turret that
   * snapped instantly onto anything had no traverse to halve, which made
   * "traverse is half as fast" a number with nowhere to go — so the mount
   * has a real slew now, and switching targets costs the angle between
   * them. Slow enough that being short-handed hurts, fast enough that a
   * properly crewed turret still feels like buyable disinterest. */
  var TURRET_SLEW = 2.4;            // radians per second, fully manned

  function updateTurret(sys, G, t, hooks, dtSim) {
    var s = G.ship;
    if (!s.turret || s.docked || s.landed) return;
    /* Running silent, the mount holds its fire: a turret that shot at
     * things would be a beacon you paid for. (Under your own hand it says
     * so: turretByHand.) */
    if (G.silentOn && !G.turretHand) return;
    var tur = TURRETS[s.turret];

    /* YOU ARE (2026-12-24, crewstation.js): at a gunnery station with your
     * hands on the mount, it goes where you point it and fires when you
     * say, and nothing here picks a target for you. */
    if (G.turretHand) { turretByHand(sys, G, t, tur, hooks, dtSim); return; }

    /* WHO IS ON IT. On a small hull, you are — one seat with everything in
     * reach is what a single-seat ship IS. On anything bigger the mount
     * wants a gunner, and a good engineer can slave it to the ship's
     * targeting system instead at half the traverse and two thirds the
     * rate. Nobody at all and it does not fire: a weapon that needs hands
     * is a weapon that needs hands. */
    var man = global.Crew ? global.Crew.turretCrewing(s)
                          : { traverse: 1, rate: 1, mode: 'pilot' };
    if (!(man.rate > 0)) {
      G.turretIdle = man;           // so the ship screen can say why
      return;
    }
    G.turretIdle = null;
    if (t < (G.turretCoolUntil || 0)) return;
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;

    /* POINT DEFENCE first: a seeker coming for you inside PD.range is the
     * target, whatever else is hostile. No slew for it - the mount is
     * already tracking what it is warning you about. */
    var inc = null, incD = PD.range;
    (sys.missiles || []).forEach(function (m) {
      if (!m.atPlayer || m.dead || m.lost || m.decoy) return;
      var dm = V.dist(m.pos, s.pos);
      if (dm < incD) { inc = m; incD = dm; }
    });
    if (inc) {
      G.turretCoolUntil = t + tur.cooldown / man.rate;
      (G.beams = G.beams || []).push(shotFx(V.clone(s.pos), V.clone(inc.pos), inc, tur.color, 'pulse', now, false, { src: s, t: t, look: 'turret' }));
      addHeat(G, (tur.heat || 0) * (tur.cooldown || 0));
      if (hooks && hooks.sound) hooks.sound('turret');
      /* Fire control is a subsystem (systems.js turretAim): up to 28%
       * likelier to stop it at four pips, never certain. */
      var pdAim = global.ShipSystems ? global.ShipSystems.turretAim(s) : 1;
      if (Math.random() < Math.min(0.95, PD.hit * pdAim)) {
        inc.dead = true;
        (G.explosions = G.explosions || []).push({ pos: V.clone(inc.pos), at: now * 1000, size: 0.5,
                                                   vel: V.clone(s.vel), t: t });
        if (hooks && hooks.say) hooks.say('Turret: seeker down', 2);
      }
      return;
    }
    var best = null, bestD = tur.range;
    var patrols = sys.patrols || [];
    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      /* Never one of your own (wing.js): she is not hostile today, and
       * the turret must not be the first to learn it if that changes. */
      if (!sp.live || !sp.hostileToPlayer || sp.dead || sp.follower) continue;
      var d = V.dist(sp.live.pos, s.pos);
      if (d < bestD) { best = sp; bestD = d; }
    }
    if (!best) return;

    /* THE SLEW. Coming onto a target the mount is already pointing at is
     * free; coming round to something behind you costs the angle at
     * whatever rate this crew can turn the handles. Stored as a bearing
     * rather than as an id so a target that dies mid-swing does not reset
     * the mount to zero — the barrel is where the barrel is. */
    var aim = V.norm(V.sub(best.live.pos, s.pos));
    var was = G.turretAim;
    if (was) {
      var dotA = Math.max(-1, Math.min(1, V.dot(was, aim)));
      var swing = Math.acos(dotA);
      if (swing > 0.02) {
        /* And fire control's pips: up to 28% quicker onto a target. */
        var need = swing / (TURRET_SLEW * man.traverse *
                            (global.ShipSystems ? global.ShipSystems.turretAim(s) : 1));
        if (t < (G.turretOnTargetAt || 0)) return;
        /* Not yet round: book the arrival and spend the time. */
        if (!G.turretSwingTo || V.dot(G.turretSwingTo, aim) < 0.999) {
          G.turretSwingTo = aim;
          G.turretOnTargetAt = t + need;
          return;
        }
      }
    }
    G.turretAim = aim;
    G.turretSwingTo = null;
    G.turretOnTargetAt = 0;
    G.turretCoolUntil = t + tur.cooldown / man.rate;
    /* The turret sits on the spine, above the axis and further back than the
     * fixed guns — it traverses, so it wants to see all round rather than to
     * point down the nose. Same offset treatment as the hardpoints, and for
     * the same reason: from the seat, a beam leaving the ship's origin
     * leaves from behind your own head. */
    var turMz = { r: 0, u: hullLen(s) * 0.12, f: hullLen(s) * 0.18 };
    (G.beams = G.beams || []).push({
      from: muzzleWorld(s, turMz), muzzle: turMz, fromShip: true,
      to: V.clone(best.live.pos), target: best.live,
      color: tur.color, variety: 'pulse', born: now, until: now + SHOT_FX_S, look: 'turret'
    });
    if (hooks && hooks.sound) hooks.sound('turret');
    /* The turret is bolted to the same hull and its waste heat goes the same
     * place. It has carried a heat rating in the catalogue since it was
     * written; this is the line that spends it. Cheap enough (3/s against a
     * bare hull's 18/s shed) that it will never cook you on its own, which
     * is right — you paid 5,600 credits not to think about it. */
    addHeat(G, (tur.heat || 0) * (tur.cooldown || 0));
    damageNpc(sys, G, best, damageAtRange(tur, bestD), t, hooks, tur, s.pos);
  }

  /* ---- THE MOUNT UNDER YOUR HAND (2026-12-24) -----------------------------
   * Astra: "The players should be able to sit at one of those consoles and
   * operate a turret remotely from that station". `G.turretHand` is set
   * while somebody is (main.js, from crewstation.js) and says where the
   * barrel points, in the world, and whether the trigger is held:
   *   { dir, fire, latch, muz: {r,u,f}, aimL: {r,u,f}, last }
   * The gun is the same gun: same damage, range, falloff, cooldown and heat
   * as when it lays itself (updateTurret), so sitting down is not a better
   * turret, it is YOUR turret. What changes is what it is pointed at: the
   * mount alone only ever picks what is already hostile, and this will hit
   * whatever is in front of it, with everything the law makes of that.
   *
   * Two things follow from it being aimed. A seeker in the sights is hit
   * nine times in ten, where the mount alone manages PD.hit: finding it is
   * the hard part, and you did that. And nobody has to be on the books: a
   * turret with no gunner fires for you, which is what a spare seat at a
   * gunnery station is for. */
  var HAND_PD = 0.9;
  function turretByHand(sys, G, t, tur, hooks, dtSim) {
    var s = G.ship, h = G.turretHand;
    G.turretIdle = null;
    /* Stand up and the mount carries on from where you left it. */
    G.turretAim = V.clone(h.dir); G.turretSwingTo = null; G.turretOnTargetAt = 0;
    var want = h.fire || h.latch;
    h.latch = false;
    if (!want) return;
    var why = G.silentOn ? 'Running silent  —  the mount holds its fire until you come out of it'
            : G.warpIndex > 0 ? 'Not under time compression  —  the mount cannot track' : null;
    if (why) {
      if (hooks && hooks.say && t >= (G.handRefusedAt === undefined ? -Infinity : G.handRefusedAt) + 4) { G.handRefusedAt = t; hooks.say(why, 4); }
      return;
    }
    if (t < (G.turretCoolUntil || 0)) return;
    G.turretCoolUntil = t + tur.cooldown;
    G.lastFiredAt = t;
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    var fx = { from: muzzleWorld(s, h.muz), muzzle: h.muz, fromShip: true, hand: true, aimL: h.aimL, range: tur.range,
               color: tur.color, variety: 'pulse', born: now, until: now + SHOT_FX_S, look: 'turret' };
    fx.to = V.addScaled(fx.from, h.dir, tur.range);
    (G.beams = G.beams || []).push(fx);
    if (hooks && hooks.sound) hooks.sound('turret');
    addHeat(G, (tur.heat || 0) * (tur.cooldown || 0));

    /* The nearest thing down the barrel takes it: a seeker, a ship, or
     * whatever of a station or a platform stands in the way. */
    var seek = null, hit = null, d0 = tur.range;
    (sys.missiles || []).forEach(function (m) {
      if (!m.atPlayer || m.dead || m.decoy) return;
      /* WHERE IT IS NOW. She has been moved this frame and the seekers have
       * not (updateMissiles runs after this), and both are doing the
       * planet's own tens of kilometres a second: at 37 km/s one 16 ms
       * frame puts a seeker 2.7 km off the bow 0.6 km from where the sight
       * draws it, which is outside any cone. */
      var at = V.addScaled(m.pos, m.vel, Math.max(0, dtSim || 0)), dm = V.dist(at, s.pos);
      if (dm < d0 && coneHit(s.pos, h.dir, at, tur.range, dm)) { seek = m; d0 = dm; }
    });
    var cands = targetsInRange(sys, G, t, tur.range);
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c.range < d0 && coneHit(s.pos, h.dir, c.state.pos, tur.range, c.range)) { hit = c.state; d0 = c.range; seek = null; }
    }
    var portHit = portOnRay(sys, G, t, s.pos, h.dir, d0);
    if (portHit) { hit = null; seek = null; d0 = portHit.dist; }
    var platHit = api.platformOnRay ? api.platformOnRay(sys, G, t, s.pos, h.dir, d0) : null;
    if (platHit) { hit = null; seek = null; portHit = null; d0 = platHit.dist; }

    if (seek) {
      fx.target = seek; fx.to = V.clone(seek.pos);
      var pdAim = global.ShipSystems ? global.ShipSystems.turretAim(s) : 1;
      var down = Math.random() < Math.min(0.97, HAND_PD * pdAim);
      if (down) {
        seek.dead = true;
        (G.explosions = G.explosions || []).push({ pos: V.clone(seek.pos), at: now * 1000, size: 0.5, vel: V.clone(s.vel), t: t });
      }
      h.last = { t: t, what: down ? 'SEEKER DOWN' : 'SEEKER  -  MISSED IT', hit: down };
      return;
    }
    if (platHit) {
      fx.target = { pos: platHit.point, rock: true, vel: V.clone((platHit.plat && platHit.plat.vel) || (platHit.sat && platHit.sat.vel) || s.vel), t0: t };
      fx.to = platHit.point;
      api.platformStruck(sys, G, t, platHit, damageAtRange(tur, d0), hooks);
      h.last = { t: t, what: 'HIT  -  platform', hit: true };
      return;
    }
    if (portHit) {
      var pv = (global.Sim && portHit.port) ? global.Sim.bodyState(portHit.port, sys, t).vel : s.vel;
      fx.target = { pos: portHit.point, rock: true, vel: V.clone(pv), t0: t };
      fx.to = portHit.point;
      stationStruck(sys, G, t, portHit, damageAtRange(tur, d0), hooks);
      h.last = { t: t, what: 'HIT  -  ' + ((portHit.port && portHit.port.name) || 'station'), hit: true };
      return;
    }
    if (!hit) return;
    fx.target = hit; fx.to = V.clone(hit.pos);
    var spec = hit.spec || liftTrader(sys, hit, t);
    h.last = { t: t, what: 'HIT  -  ' + (hit.name || (spec && spec.name) || 'ship'), hit: true };
    if (spec) damageNpc(sys, G, spec, damageAtRange(tur, d0), t, hooks, tur, muzzleWorld(s, h.muz));
  }

  /* ---- missiles ---------------------------------------------------------
   * A missile is a canister with an opinion: same integration idea, but its
   * thrust is a saturated pursuit command toward the target's current
   * position plus a first-order lead. Proximity-fused, finite fuel. */
  function fireMissile(sys, G, t, hooks) {
    var s = G.ship;
    /* NOT ON THE POWER BOARD (noted 2026-12-09, when the missiles and life
     * support were merged). The power board's weapon pips (systems.js) set
     * how fast the GUNS cool; a missile leaves the rail without asking it.
     * That reads right - ordnance carries its own motor and seeker - but it
     * was never a decision, only what happened when the two lines of work
     * met. If pips should matter (say, to the seeker's lock time), this is
     * the place. */
    /* Nothing else leaves a rail that already has something stuck on it. */
    if (G.hungSeeker) {
      if (hooks && hooks.say) hooks.say('Rail is fouled — jettison or wait', 2);
      return;
    }
    if (!(s.missiles > 0) || s.docked || s.landed) {
      if (hooks && hooks.say) hooks.say(s.missiles > 0 ? 'Not now' : 'No missiles aboard', 2);
      return;
    }
    /* A ROCK TORPEDO IS NOT ON THE TRIGGER. Astra: "the player should have
     * to use an internal panel, uncover the launch switch, then launch it."
     * So the missile key refuses it and says where the switch is. */
    var armedM = MISSILES[s.missileId];
    if (armedM && armedM.torpedo) {
      if (hooks && hooks.say) hooks.say('Rock torpedoes launch from their own mount key, pressed twice, or the ordnance panel - F5, WEAPONS tab', 5);
      return;
    }
    var target = null;
    if (G.navTarget && G.navTarget.kind === 'ship') {
      var patrols = sys.patrols || [];
      for (var i = 0; i < patrols.length; i++) {
        var sp = patrols[i];
        if (sp.dead) continue;
        if (sp.id === G.navTarget.id) { target = sp; break; }
      }
      if (!target) {
        // A rail trader: lift it so the missile has something real to chase.
        var ships = global.Sim.shipsAll(sys, t);
        for (var j = 0; j < ships.length; j++) {
          if (ships[j].id === G.navTarget.id) { target = liftTrader(sys, ships[j], t); break; }
        }
      }
    }
    /* A ship on your own wing is not a lock (wing.js, 2026-12-23). Nor is
     * the pod of a ship of yours (shippod.js, 2026-12-28): the line reads
     * "The Kestrel pod is one of yours". */
    if (target && (target.follower || target.pod)) {
      if (hooks && hooks.say) hooks.say('The ' + target.name + ' is one of yours - no launch', 3);
      return;
    }
    var m = MISSILES[s.missileId || 'hawk'] || MISSILES.hawk;
    /* A rocket needs no lock: it goes where the nose points. A lock it is
     * given is only remembered, so the fuse can name what it hit. */
    var unguided = m.guide === 'none';
    if (!unguided && (!target || !target.live)) {
      if (hooks && hooks.say) hooks.say('Missile needs a ship lock — [ ] a ship first', 3);
      return;
    }
    if (target && !target.live) target = null;

    /* Did it leave the rail? Bootleg ordnance sometimes does not. The round
     * is spent either way — the motor lit. */
    if (m.grey) {
      var pHang = hangChanceFor(s.heat || 0) * batchFactor(s);
      if (Math.random() < pHang) {
        var hr = racksOf(s)[s.missileId];
        if (hr) hr.n = Math.max(0, hr.n - 1);
        syncRacks(s);
        G.hungSeeker = { until: t + HANG_WINDOW, rack: s.missiles, kind: m.id };
        if (hooks && hooks.say) {
          hooks.say('SEEKER HUNG — BACKSPACE TO JETTISON RACK (' +
                    (hr ? hr.n : 0) + ' left)', HANG_WINDOW);
        }
        if (hooks && hooks.sound) hooks.sound('warn');
        return;
      }
    }

    /* Off the RACK, and the legacy counter follows it rather than the other
     * way round. */
    var rack = racksOf(s)[s.missileId];
    if (rack) rack.n = Math.max(0, rack.n - 1);
    syncRacks(s);
    /* A gunner aboard guides it (crew.js gunnery): a seeker that can follow
     * a faster-crossing target, and slips off one less often. */
    var gy = gunneryOf(s);
    breakCover(G, t);
    (sys.missiles = sys.missiles || []).push({
      /* 60 m ahead, or clear of her bow where she is longer (2026-12-12
       * anchor audit: 65 m inside a Capital's bow, 90 m inside a Carrier's). */
      pos: V.addScaled(s.pos, s.fwd, Math.max(0.06, hullLen(s) / 2 + 0.02)),
      vel: V.addScaled(s.vel, s.fwd, m.speed0),
      target: target, dmg: m.dmg, accel: m.accel,
      born: t, dies: t + m.life, fuse: m.fuse,
      track: unguided ? 0 : (m.track || SEEKER_TRACK) * gy.trackMul, slip: gy.slipMul,
      /* What it follows (MISSILES, GUIDANCE). A rocket burns along the nose
       * it left; a semi-active seeker rides THIS lock, by id. */
      guide: m.guide || 'ir', mid: m.id,
      burnDir: unguided ? V.clone(s.fwd) : null,
      lockId: m.guide === 'sarh' && G.navTarget ? G.navTarget.id : null
    });
    /* Launching at someone is assault the moment the seeker goes hot. A
     * rocket loosed at nobody is not - the crime comes if it hits someone
     * (updateMissiles). */
    if (target) crime(sys, G, t, 'assault', target, hooks);
    if (hooks && hooks.sound) hooks.sound('missile');
  }

  /* THE ORDNANCE PANEL'S LAUNCH SWITCH, and the only way a rock torpedo
   * leaves the ship. The cover has to be up (G.torpCover, lifted on the
   * panel) and it drops again the moment one goes: one charge per lift.
   * Returns { ok, why }. */
  function launchTorpedo(sys, G, t, id, hooks) {
    var s = G.ship, m = MISSILES[id];
    function no(why) { if (hooks && hooks.say) hooks.say(why, 4); return { ok: false, why: why }; }
    if (!m || !m.torpedo) return no('Nothing loaded');
    if (!G.torpCover) return no('Lift the switch cover first');
    if (s.docked || s.landed) return no('Not from a berth or the ground');
    if (G.warpIndex > 0) return no('Not under time compression');
    if (!global.Mining) return no('No launcher');
    var mineAhead = global.Mining.torpedoHeld ? global.Mining.torpedoHeld(sys, G, t) : null;
    if (mineAhead) return no('Torpedo held  -  ' + mineAhead);
    var rk = racksOf(s)[id];
    if (!rk || !(rk.n > 0)) return no('No ' + m.name.toLowerCase() + ' aboard');
    rk.n -= 1;
    if (rk.n <= 0) delete racksOf(s)[id];
    syncRacks(s);
    G.torpCover = false;
    G.torpGuard = null;
    var tp = global.Mining.launchTorpedo(sys, G, t, m, hooks);
    if (hooks && hooks.sound) hooks.sound('missile');
    return { ok: true, torpedo: tp };
  }

  /* Dump the rack. Certain, total, and free of consequences beyond the
   * ordnance itself — which is exactly what makes riding it out a real
   * decision rather than a formality. */
  /* Whose rail it is stuck on. Not simply the armed rack: firing the last
   * round of one arms the next, so a hung last bootleg left clean Hawks
   * under the trigger and it was the Hawks that went (2026-12-24, when a
   * key first reached this). */
  function hungRack(G) {
    var racks = racksOf(G.ship), h = G.hungSeeker;
    return (h && racks[h.kind]) || racks[G.ship.missileId] || null;
  }
  function jettisonRack(G, hooks) {
    if (!G.hungSeeker) return false;
    var hung = hungRack(G), lost = hung ? hung.n : G.ship.missiles;
    /* THE FOULED RACK GOES, not the whole magazine. With one rack those were
     * the same sentence; with two they are not, and dumping a clean crate
     * of Hawks because a bootleg hung on the rail beside it would be the
     * game punishing the wrong decision. */
    var racks = racksOf(G.ship);
    if (hung) delete racks[hung.id];
    syncRacks(G.ship);
    G.hungSeeker = null;
    if (hooks && hooks.say) {
      hooks.say(lost > 0 ? 'Rack away — ' + lost + ' round' + (lost === 1 ? '' : 's') + ' overboard, hull intact.'
                         : 'Rack away, and the hung round with it. Hull intact.', 5);
    }
    if (hooks && hooks.sound) hooks.sound('click');
    return true;
  }

  /* The window closing. Cold hulls usually clear; hot ones usually do not.
   * Rolled at the moment of resolution rather than at the moment of the
   * hang, so the heat that decides it is the heat you are carrying WHEN IT
   * MATTERS — cutting your burn during those two seconds is a real thing
   * you can do about it. */
  function resolveHungSeeker(sys, G, t, hooks) {
    var h = G.hungSeeker, hung = hungRack(G);
    if (!h || t < h.until) return;
    G.hungSeeker = null;

    var heat = G.ship.heat || 0;
    var span = Math.max(0, Math.min(1, heat / 100));
    var clear = HANG_CLEAR_COLD + (HANG_CLEAR_HOT - HANG_CLEAR_COLD) * span;
    if (Math.random() < clear) {
      if (hooks && hooks.say) hooks.say('Seeker separated late — rail clear.', 4);
      if (hooks && hooks.sound) hooks.sound('missile');
      return;
    }

    /* Off the rack itself. Zeroing only the counter gave the rounds back
     * the next time anything read the racks. */
    var rounds = hung ? hung.n : G.ship.missiles;
    var dmg = Math.max(COOKOFF_FLOOR, rounds * COOKOFF_PER_ROUND);
    if (hung) { hung.n = 0; syncRacks(G.ship); } else G.ship.missiles = 0;
    G.ship.hullHp = Math.max(0, (G.ship.hullHp || 0) - dmg);
    if (hooks && hooks.say) {
      hooks.say('RACK COOKED OFF — ' + Math.round(dmg) + ' hull, ' +
                rounds + ' round' + (rounds === 1 ? '' : 's') + ' gone.', 8);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
  }

  /* ---- LOSING THE LOCK (2026-10-25) ----------------------------------------
   * Until now a seeker never lost anything: it chased until it hit or its
   * fuel ran out, which left "missile targeting accuracy" — what Astra says
   * a gunner improves — nothing to improve. And the Bootleg's catalogue
   * line already promised a seeker that "gives up if the target turns
   * hard"; nothing did.
   *
   * So a seeker has a TRACK RATE: how fast the target may slide across its
   * view (the line-of-sight rate, |r x v| / r^2, rad/s) before it starts to
   * slip. Over it, the chance of losing lock is a hazard that grows with how
   * far over — SEEKER_SLIP per second at twice the limit. Lost, the motor
   * stops steering and it coasts: it can still blunder into the target, it
   * will not chase. Inside SEEKER_COMMIT of the target it is committed and
   * cannot lose it, so the end-game geometry of every hit is not a coin.
   *
   * Calibrated against this very loop (2026-10-25): from 10 km, a target
   * crossing at 0.2 km/s is hit every time by both; at 0.5 the Bootleg hits
   * about one in ten and the Hawk always; at 0.8 the Hawk about a third.
   * An exceptional gunner takes those to about 80% and 100%. NPCs here hardly
   * manoeuvre, so what loses a lock in practice is launching at something
   * crossing fast — a shot the player chooses to take. */
  var SEEKER_TRACK = 0.05, SEEKER_SLIP = 0.5, SEEKER_COMMIT = 1.5;
  /* A police missile at the player. Same flight as yours (updateMissiles),
   * marked atPlayer so the chase reads the player's ship. */
  function firePoliceMissile(sys, G, t, sp, hooks) {
    var m = POLICE_MISSILE, s = G.ship;
    var dir = V.norm(V.sub(s.pos, sp.live.pos));
    (sys.missiles = sys.missiles || []).push({
      pos: V.addScaled(sp.live.pos, dir, 0.06),
      vel: V.addScaled(sp.live.vel, dir, m.speed0),
      atPlayer: true, from: sp.id, dmg: m.dmg, accel: m.accel,
      born: t, dies: t + m.life, fuse: m.fuse
    });
    sp.missilesLeft -= 1;
    sp.missileAt = t + m.every;
    if (hooks && hooks.say) {
      hooks.say('MISSILE LAUNCH - ' + (sp.name || 'police') + ' - ' +
                Math.round(V.dist(sp.live.pos, s.pos)) + ' km. Burn away early or take it.', 5);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
  }


  /* ---- countermeasures (Astra, 2026-10-18: "we need countermeasures
   * against missiles") -----------------------------------------------------
   * Four, chosen with her, and each answers a seeker differently:
   *
   *   DECOYS (O): a utility launcher and a rack of charges bought like heat
   *     sinks. A charge goes out aft, hot and bright for a few seconds; each
   *     seeker coming for you rolls once against it, likelier the closer it
   *     is to impact - so a decoy fired at the last moment works best, and
   *     one fired the moment the warning sounds is a coin toss.
   *   RADIOACTIVES: Astra - "dumping radioactives would be a very hot 1t
   *     object, maybe working like a no oxygen flare. You'd use a
   *     high-activity isotope, and a lot of it." Jettison a tonne or more of
   *     waste or fissiles with seekers inbound and it is a flare far better
   *     than a charge, burning for longer. Dumping waste is still a crime.
   *   POINT DEFENCE: the auto-turret shoots a seeker inside 3 km before it
   *     shoots a ship. A hit kills it.
   *   ECM (SHIFT+O): an internal jammer. While it is on, every seeker
   *     within 12 km has a steady chance a second of losing lock and
   *     flying on blind. It costs heat.
   *
   * The law and the navy carry decoys against YOUR missiles (Astra: navy and
   * police only), six a hull, dropped when a seeker is 4 km out.
   *
   * A seeker that is lured chases the decoy; when the decoy burns out it
   * has lost lock and flies straight until its fuel is gone. */
  var DECOY = { id: 'decoy', name: 'Decoy charge', price: 60, pull: 0.5, life: 8, kick: 0.05,
                pitch: 'Hot, bright, and not you.' };
  var FLARE = { pull: 0.85, life: 25, minTonnes: 1 };
  var ECM = { range: 12, loseRate: 0.12, heat: 4 };
  var PD = { range: 3, hit: 0.45 };
  var NPC_DECOYS = 6, NPC_DECOY_RANGE = 4, NPC_DECOY_PULL = 0.55;

  function decoyRackSize(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'decoyrack') return list[i].item.rack;
    return 0;
  }
  function hasEcm(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'ecm') return true;
    return false;
  }
  /* Closer to impact, likelier to bite: the seeker is looking at a small
   * patch of sky and the decoy fills it. */
  function lureOdds(d) { return d < 1.5 ? 1 : d < 6 ? 0.8 : 0.5; }

  function spawnDecoy(sys, t, pos, vel, pull, life, against) {
    var dc = { pos: V.clone(pos), vel: V.clone(vel), born: t, dies: t + life, pull: pull, seduced: 0 };
    (sys.decoys = sys.decoys || []).push(dc);
    (sys.missiles || []).forEach(function (ms) {
      if (ms.torp || ms.lost || ms.decoy || ms.dead) return;
      /* Heat and light lure a heat seeker. A radar seeker is looking for a
       * radar return and a rocket is looking at nothing (GUIDANCE). */
      if (ms.guide && ms.guide !== 'ir') return;
      if (!against(ms)) return;
      var d = V.dist(ms.pos, pos);
      if (d > 15) return;
      if (Math.random() < pull * lureOdds(d)) { ms.decoy = dc; dc.seduced++; }
    });
    return dc;
  }

  function launchDecoy(sys, G, t, hooks) {
    var s = G.ship;
    function no(why) { if (hooks && hooks.say) hooks.say(why, 3); return false; }
    if (!decoyRackSize(s)) return no('No decoy launcher fitted');
    if (!(s.decoys > 0)) return no('Decoy rack empty - charges at any yard');
    if (s.docked || s.landed) return no('Not from a berth or the ground');
    s.decoys -= 1;
    var aft = V.scale(s.fwd, -1);
    var dc = spawnDecoy(sys, t, V.addScaled(s.pos, aft, 0.05), V.addScaled(s.vel, aft, DECOY.kick),
                        DECOY.pull, DECOY.life, function (ms) { return ms.atPlayer; });
    if (hooks && hooks.say) {
      hooks.say(dc.seduced ? 'DECOY AWAY - ' + dc.seduced + ' seeker' + (dc.seduced === 1 ? '' : 's') +
                             ' chasing it  ·  ' + s.decoys + ' left'
                           : 'Decoy away - nothing took it  ·  ' + s.decoys + ' left', 3);
    }
    if (hooks && hooks.sound) hooks.sound('click');
    return true;
  }

  /* A tonne or more of something very radioactive, overboard: the hottest
   * thing in the sky for half a minute. Called by the jettison. */
  function dropFlare(sys, G, t, pos, vel, hooks) {
    var inbound = (sys.missiles || []).some(function (m) { return m.atPlayer && !m.lost && !m.dead; });
    var dc = spawnDecoy(sys, t, pos, vel, FLARE.pull, FLARE.life, function (ms) { return ms.atPlayer; });
    dc.hot = true;
    if (inbound && hooks && hooks.say) {
      hooks.say(dc.seduced ? 'HOT DUMP - ' + dc.seduced + ' seeker' + (dc.seduced === 1 ? '' : 's') + ' chasing the isotope'
                           : 'Hot dump - the seekers stayed on you', 4);
    }
    return dc;
  }

  function toggleEcm(G, hooks) {
    if (!hasEcm(G.ship)) { if (hooks && hooks.say) hooks.say('No ECM jammer fitted', 3); return false; }
    G.ecmOn = !G.ecmOn;
    if (hooks && hooks.say) hooks.say(G.ecmOn ? 'ECM ON - seekers within ' + ECM.range + ' km may lose lock. You are lit up on every scope in the system, with no ID code.'
                                              : 'ECM off', 4);
    if (hooks && hooks.sound) hooks.sound('click');
    return G.ecmOn;
  }

  /* Once a frame: decoys drift and burn out; the jammer works. */
  function updateCountermeasures(sys, G, t, dt, hooks) {
    if (sys.decoys && sys.decoys.length) {
      sys.decoys = sys.decoys.filter(function (dc) {
        if (t >= dc.dies) return false;
        dc.pos = V.addScaled(dc.pos, dc.vel, dt);
        return true;
      });
    }
    var s = G.ship;
    /* Silent, for Sim (heat, who notices you) and for the law (no ID). */
    /* 2026-12-21: and not while the shield is still ringing from a hard
     * brake out of slipspace (shieldbrake.js). A rung field is bright, and
     * bright is the opposite of dark. The switch stays where she left it,
     * so cover comes back by itself when the ring is out. */
    s.silent = !!(G.silentOn && hasShroud(s) && !s.docked && !s.landed && !G.ecmOn &&
                  t >= (G.silentBreakUntil || 0) && !((s.throttle || 0) > SILENT.throttle) &&
                  !(global.ShieldBrake && global.ShieldBrake.ringing(s)));
    /* Loud, for Sim.updateEncounters and the scan: a jammer is the
     * brightest thing on every scope in the system, with no ID code. */
    s.ecmLoud = !!(G.ecmOn && hasEcm(s) && !s.docked && !s.landed);
    if (!s.ecmLoud || !(dt > 0)) return;
    addHeat(G, ECM.heat * dt);
    var p = 1 - Math.exp(-ECM.loseRate * dt);
    /* A jammer has nothing to say to a rocket, and a semi-active seeker,
     * which is reading a reflection off you that someone else is painting,
     * is twice as easy to drown as one carrying its own radar or a heat
     * eye (GUIDANCE). */
    var pSarh = 1 - Math.exp(-2 * ECM.loseRate * dt);
    (sys.missiles || []).forEach(function (ms) {
      if (!ms.atPlayer || ms.lost || ms.dead || ms.decoy) return;
      if (ms.guide === 'none') return;
      if (V.dist(ms.pos, s.pos) > ECM.range) return;
      if (Math.random() < (ms.guide === 'sarh' ? pSarh : p)) {
        ms.lost = true;
        if (hooks && hooks.say) hooks.say('ECM - a seeker has lost lock', 3);
      }
    });
  }

  /* The law's decoys against your missile: once, when it is 4 km out. */
  function npcDecoy(sys, t, ms, tgt) {
    var sp = tgt.live && tgt.live.spec ? tgt.live.spec : tgt;
    if (!sp || (sp.kind !== 'police' && sp.kind !== 'navy')) return;
    if (sp.decoysLeft === undefined) sp.decoysLeft = NPC_DECOYS;
    if (!(sp.decoysLeft > 0)) return;
    sp.decoysLeft -= 1;
    var kick = V.norm({ x: Math.random() - 0.5, y: Math.random() - 0.5, z: Math.random() - 0.5 });
    spawnDecoy(sys, t, tgt.live.pos, V.addScaled(tgt.live.vel, kick, DECOY.kick), NPC_DECOY_PULL, DECOY.life,
               function (m) { return m === ms; });
  }

  /* An unidentified jammer, written up by the cop that watched it. */
  var JAM_CITATION = 250;
  function citeJamming(G, spec, hooks) {
    var fac = spec.faction || 'civil';
    G.wanted = G.wanted || {};
    G.wanted[fac] = (G.wanted[fac] || 0) + JAM_CITATION;
    if (hooks && hooks.say) {
      hooks.say((spec.name || 'Police') + ': "Unidentified contact, you are jamming. Cut it and squawk your ID." - cited ' +
                JAM_CITATION + ' cr, bounty now ' + Math.round(G.wanted[fac]) + ' cr', 7);
    }
    if (hooks && hooks.sound) hooks.sound('warn');
  }


  /* ---- the shroud suite: silent running (Astra, 2026-10-19) ---------------
   * "Those jammers should be hard to come by, and probably at the end of
   * their own quest line. Because if you want to be able to do a sabotage
   * mission, you got to be able to get in and out without being detected or
   * identified." The ECM is the loud panic button and stays in the yards;
   * this is the quiet one, and nobody sells it (unlisted): it is the reward
   * at the end of the navy's or the Syndicate's second chain (arcs.js).
   *
   * Silent running, chosen with her: SHIFT+X. Transponder dark, emissions
   * masked, radiators shut.
   *   - Ships notice you only inside SILENT.wakeKm (Sim, ship.silent).
   *   - Nobody can read an ID: a crime committed while silent is reported
   *     as an unidentified hull and carries no bounty; so is a theft, and a
   *     sabotage.
   *   - The price is heat: with the radiators shut the hull sheds nothing
   *     and the suite itself runs warm (Sim.updateHeating), so cover lasts
   *     a couple of minutes before the heat limit - then the battle shield
   *     and the hull pay, the same rule as an atmosphere.
   *   - Firing anything, or burning over half throttle, breaks cover for a
   *     few seconds. The auto-turret holds its fire while you run silent.
   *   - It cannot run with the ECM on: the jammer is the loudest thing in
   *     the sky. */
  var SILENT = { throttle: 0.5, breakS: 5 };
  function hasShroud(ship) {
    var list = fittedList(ship);
    for (var i = 0; i < list.length; i++) if (list[i].item.kind === 'shroud') return true;
    return false;
  }
  function toggleSilent(G, hooks) {
    if (!hasShroud(G.ship)) { if (hooks && hooks.say) hooks.say('No shroud suite fitted', 3); return false; }
    /* Turning it ON while the shield rings from the brake is refused, with
     * the reason and the wait (doctrine 5). Turning it off never is. */
    if (!G.silentOn && global.ShieldBrake && global.ShieldBrake.ringing(G.ship)) {
      if (hooks && hooks.say) hooks.say('Shield still ringing from the brake, no cover for ' + Math.ceil(G.ship.shieldRing) + ' s', 4);
      return false;
    }
    G.silentOn = !G.silentOn;
    if (G.silentOn) G.ecmOn = false;
    if (hooks && hooks.say) {
      hooks.say(G.silentOn ? 'SILENT RUNNING - transponder dark, radiators shut. Heat will build. Firing, or burning past half throttle, breaks cover.'
                           : 'Silent running off - transponder live, radiators open', 5);
    }
    if (hooks && hooks.sound) hooks.sound('click');
    return G.silentOn;
  }
  function breakCover(G, t) { if (G.silentOn) G.silentBreakUntil = t + SILENT.breakS; }

  /* SEMI-ACTIVE RADAR, the launcher's half (GUIDANCE). Lit while the ship
   * that fired it holds the same lock, is flying (not docked, landed or
   * wrecked), and has the target within SARH_CONE of its nose. */
  var SARH_CONE = 60 * Math.PI / 180;
  function sarhLit(G, ms, tgt) {
    var s = G.ship;
    if (!s || s.docked || s.landed || s.crashed) return false;
    if (!G.navTarget || G.navTarget.kind !== 'ship' || G.navTarget.id !== ms.lockId) return false;
    var to = V.sub(tgt.live.pos, s.pos), d = V.len(to);
    if (!(d > 1e-9) || !s.fwd) return true;
    return V.dot(to, s.fwd) / d >= Math.cos(SARH_CONE);
  }

  /* A ROCKET'S FLIGHT (GUIDANCE 'none'). Substepped like a seeker so it
   * cannot step through a fuse. What it can hit: the lock it was given, if
   * any, and every flying patrol or lifted ship in the system - a rocket
   * does not know whose side anyone is on. Returns false once it has gone
   * off (or there is nothing left of it to fly). */
  function flyRocket(sys, G, t, ms, dt, hooks) {
    var cands = [];
    if (ms.target && ms.target.live && !ms.target.dead) cands.push(ms.target);
    (sys.patrols || []).forEach(function (sp) {
      /* Not a ship on your own wing (wing.js): "does not know whose side
       * anyone is on" was written when nobody was on yours. Nor the pod
       * of a ship of yours (shippod.js, 2026-12-28). */
      if (sp && !sp.dead && sp.live && sp !== ms.target && !sp.follower && !sp.pod) cands.push(sp);
    });
    var left = dt, guard = 0;
    while (left > 1e-9 && guard++ < 200) {
      var near = Infinity, hit = null;
      for (var c = 0; c < cands.length; c++) {
        var dd = V.dist(cands[c].live.pos, ms.pos);
        if (dd < near) { near = dd; hit = cands[c]; }
      }
      if (hit && near < ms.fuse) { rocketHit(sys, G, t, ms, hit, hooks); return false; }
      var relSp = Math.max(0.2, V.len(ms.vel) + 0.5);
      var h = Math.min(left, 0.5, Math.max(0.02, (isFinite(near) ? near : 10) / relSp * 0.4));
      ms.vel = V.addScaled(ms.vel, ms.burnDir || V.norm(ms.vel), ms.accel * h);
      ms.pos = V.addScaled(ms.pos, ms.vel, h);
      left -= h;
    }
    for (var c2 = 0; c2 < cands.length; c2++) {
      if (V.dist(cands[c2].live.pos, ms.pos) < ms.fuse) { rocketHit(sys, G, t, ms, cands[c2], hooks); return false; }
    }
    return true;
  }
  function rocketHit(sys, G, t, ms, who, hooks) {
    (G.explosions = G.explosions || []).push({
      pos: V.clone(ms.pos),
      at: (typeof performance !== 'undefined' ? performance.now() : 0), size: 1.2,
      vel: V.clone(who.live.vel || ms.vel), t: t
    });
    /* Fired at nobody, it is assault on whoever it found. Fired at a lock,
     * that was already booked at launch. */
    if (who !== ms.target) crime(sys, G, t, 'assault', who, hooks);
    damageNpc(sys, G, who, ms.dmg, t, hooks);
    if (hooks && hooks.sound) hooks.sound('explosion');
  }

  function updateMissiles(sys, G, t, dtSim, hooks) {
    var list = sys.missiles;
    if (!list || !list.length) return;
    var keep = [];
    for (var i = 0; i < list.length; i++) {
      var ms = list[i];
      if (ms.torp) { keep.push(ms); continue; }               // mining.js flies these
      /* At the player: the chase reads your ship; a berth or the ground
       * is cover. */
      if (ms.dead || t >= ms.dies) continue;
      /* No lock: straight on until the motor is spent. */
      if (ms.lost) { ms.pos = V.addScaled(ms.pos, ms.vel, Math.max(0, dtSim)); keep.push(ms); continue; }
      /* A ROCKET (guide 'none'): the motor burns along the line it left
       * on for its whole life, and it goes off on whatever ship it passes
       * within its fuse of. */
      if (ms.guide === 'none') {
        if (flyRocket(sys, G, t, ms, Math.max(0, dtSim), hooks)) keep.push(ms);
        continue;
      }
      var tgt = ms.atPlayer ? ((G.ship.docked || G.ship.landed || G.ship.crashed) ? null : { live: G.ship })
                            : ms.target;
      if (!tgt || tgt.dead || !tgt.live) continue;    // nothing left to chase
      /* The law drops a decoy at a seeker 4 km out. */
      if (!ms.atPlayer && !ms.decoy && !ms.npcRolled && V.dist(ms.pos, tgt.live.pos) < NPC_DECOY_RANGE) {
        ms.npcRolled = true;
        npcDecoy(sys, t, ms, tgt);
      }
      /* SEMI-ACTIVE RADAR: it homes on the reflection of YOUR radar, so it
       * is guided only while you keep painting the target - the same lock,
       * and the target within SARH_CONE of the nose. Lose either and it is
       * blind for good: the seeker does not find the target again. */
      if (ms.guide === 'sarh' && !ms.atPlayer && !sarhLit(G, ms, tgt)) {
        ms.lost = true;
        if (hooks && hooks.say) hooks.say('Goshawk lost illumination - keep the lock and your nose on the target', 4);
        keep.push(ms); continue;
      }
      /* Lured: the decoy is the target; when it burns out, the lock is gone. */
      if (ms.decoy) {
        if (t >= ms.decoy.dies) { ms.decoy = null; ms.lost = true; keep.push(ms); continue; }
        tgt = { live: ms.decoy };
      }

      var left = Math.max(0, dtSim), guard = 0;
      var hitIt = false;
      while (left > 1e-9 && guard++ < 200) {
        var to = V.sub(tgt.live.pos, ms.pos);
        var d = V.len(to);
        if (d < ms.fuse) { hitIt = true; break; }

        /* Everything in the RELATIVE frame. The first version led the
         * target with its absolute velocity — which in orbit is forty
         * kilometres a second of planet-going-round-star that the missile
         * shares — and aimed the seeker eight hundred kilometres up-orbit
         * of a target six kilometres away. Lead is relative position plus
         * relative velocity times time-to-go, nothing else. */
        var relVel = V.sub(tgt.live.vel, ms.vel);
        var relSpeed = V.len(relVel);
        var tGo = Math.min(25, d / Math.max(0.05, relSpeed));
        var cmd = V.norm(V.addScaled(to, relVel, tGo));

        /* Substep small enough that one step cannot fly through the fuse. */
        var h = Math.min(left, 0.5, Math.max(0.02, d / Math.max(0.2, relSpeed) * 0.4));
        /* Does it keep the lock this step? A live roll, like a shot
         * connecting: this is the moment, not the world. */
        if (!ms.lost && ms.track && d > SEEKER_COMMIT) {
          var losRate = V.len(V.cross(to, relVel)) / (d * d);
          if (losRate > ms.track) {
            var hz = SEEKER_SLIP * (losRate / ms.track - 1) * (ms.slip === undefined ? 1 : ms.slip);
            if (Math.random() < 1 - Math.exp(-hz * h)) {
              ms.lost = true;
              if (hooks && hooks.say) hooks.say('Seeker lost lock', 3);
            }
          }
        }
        if (!ms.lost) ms.vel = V.addScaled(ms.vel, cmd, ms.accel * h);
        ms.pos = V.addScaled(ms.pos, ms.vel, h);
        left -= h;
      }
      if (hitIt || V.dist(tgt.live.pos, ms.pos) < ms.fuse) {
        (G.explosions = G.explosions || []).push({
          pos: V.clone(ms.pos),
          at: (typeof performance !== 'undefined' ? performance.now() : 0), size: 1.2,
          vel: V.clone(tgt.live.vel || ms.vel), t: t
        });
        /* No delivery and no direction: a warhead has no variety, and it goes
         * off ON the hull rather than arriving from anywhere. Both arguments
         * are optional precisely so this line does not have to lie. */
        if (ms.decoy) { /* it got the decoy */ }
        else if (ms.atPlayer) damagePlayer(G, ms.dmg, hooks, null, V.clone(ms.pos), ms.from);
        else damageNpc(sys, G, tgt, ms.dmg, t, hooks);
        if (hooks && hooks.sound) hooks.sound('explosion');
        continue;
      }
      keep.push(ms);
    }
    sys.missiles = keep;
  }

  /* ---- NPCs shooting back ----------------------------------------------
   * Abstract hitscan rather than simulated bolts: every cooldown, an armed
   * hostile in range rolls against a hit chance that falls with range and
   * with how fast the player is crossing its sights. Dodging is therefore
   * real — thrust hard sideways and you are measurably harder to hit — but
   * nobody is asked to dogfight the frame timer. */
  /* Whose guns are on you, in range or not. The contacts panel asks the same
   * question (main.js), so it never calls a ship beaten while she shoots. */
  function shootsAtYou(sp) {
    /* Two ways to be shooting at the player: hunting them, or being
     * robbed by them. The second is new — a merchantman that fires
     * while it runs. */
    if (!sp || (!sp.hostileToPlayer && !sp.defending)) return false;
    /* Busy with somebody else (aggression.js fires those guns). */
    if ((sp.target || sp.defendTarget) && !sp.hostileToPlayer) return false;
    return isArmedNpc(sp);                              // shuttles carry nothing
  }
  function updateNpcFire(sys, G, t, dtSim, hooks) {
    var s = G.ship;
    /* Docked or landed, no NPC fires at anything: not at you, and not at
     * a pod of yours either (2026-12-28, below). A hunt that should end
     * meanwhile is ended by shippod.js sync, which does run. */
    if (s.docked || s.landed) return;
    var patrols = sys.patrols || [];
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;

    for (var i = 0; i < patrols.length; i++) {
      var sp = patrols[i];
      if (!sp.live || sp.dead) continue;
      if (!shootsAtYou(sp)) continue;
      /* SUBDUING, NOT KILLING (milsats.js, slice 5): a warship that ordered
       * you to heave to for questioning fires to disable - and holds fire
       * once your hull is down, keeping you at gunpoint until you stop. */
      if (sp.subdue && s.hullMax > 0 && s.hullHp / s.hullMax < (global.Milsats ? global.Milsats.SUBDUE_FLOOR : 0.35)) continue;

      /* The Syndicate's own police patrol — not a loitering pirate, which
       * stays on NPC_GUN like it always has — carries what its own
       * enforcement wing can buy. See SYNDICATE_GUN. */
      var elite = sp.kind === 'police' && sp.faction === 'outlaw';
      /* A naval hunter (hunters.js) fights like the law, trained and
       * missile-armed, with the law's gun: frightening is the point. */
      var cop = (sp.kind === 'police' || sp.hunter) && !sp.defending;
      /* A Syndicate runner who has opened fire (aggression.js) shoots the
       * gun under her cargo hatch, the same one she uses on a freighter. */
      var showed = sp.raider || sp.firedOnYouAt !== undefined;
      var gun = showed ? NPC_GUN
              : (sp.kind === 'trader' || sp.defending) ? TRADER_GUN
              : carriesDriver(sp) ? NPC_DRIVER
              : elite ? SYNDICATE_GUN : cop ? POLICE_GUN : NPC_GUN;
      /* NOT ALWAYS AT YOU (2026-12-28, Follow me stage 2). Until now a
       * ship hostile to you fired only at you. WingFight.aimAt says what
       * this shot is at instead, when there is such a thing and it is
       * inside this gun's reach: in this stage's first cut, the pod of a
       * lost ship of yours that this ship has turned on (shippod.js);
       * since the stage's last task, first the ship on your wing that hit
       * this ship last, and then the pod. It
       * is asked here, straight after the gun is chosen and before the
       * police missile and the range test below, both of which are about
       * you. With nothing else to aim at the answer is null and
       * everything below is as it was. */
      var other = global.WingFight && global.WingFight.aimAt ? global.WingFight.aimAt(sys, G, sp, gun, t) : null;
      if (other) { global.WingFight.shotAt(sys, G, sp, other, gun, t, hooks); continue; }
      var d = V.dist(sp.live.pos, s.pos);
      /* A cop with a fugitive in reach and a missile left: away it goes,
       * when the guns are not enough - running, or the shield still up. */
      if (cop && sp.hostileToPlayer && !sp.subdue && d <= POLICE_MISSILE.range) {
        if (sp.missilesLeft === undefined) sp.missilesLeft = POLICE_MISSILE.rack;
        var running = d > gun.range * 0.7;
        if (sp.missilesLeft > 0 && t >= (sp.missileAt || 0) &&
            (running || (s.shield && s.shieldHp > 10))) {
          firePoliceMissile(sys, G, t, sp, hooks);
        }
      }
      if (d > gun.range) continue;
      if (t < (sp.coolUntil || 0)) continue;
      sp.coolUntil = t + gun.cooldown;
      /* Their emitter, their hull. No `by` — a ship that overheats firing
         its own guns did that to itself. */
      addNpcHeat(sp, (gun.heat || 0) * (gun.cooldown || 0), null);

      /* A slug is fired, not rolled: it flies, and whether it hits is
       * where it goes against where you go (massdriver.js fireNpc). */
      if (gun.kinetic) {
        if (global.MassDriver) global.MassDriver.fireNpc(sys, G, t, sp, gun, hooks);
        continue;
      }
      var transverse = V.len(V.sub(s.vel, sp.live.vel));
      /* Police gunnery is trained for a runner: a firmer floor and less
       * lost to speed than a pirate's. */
      var chance = Math.max(cop ? 0.25 : 0.12, Math.min(0.85,
        1.0 - d / gun.range * 0.5 - transverse * (cop ? 0.8 : 1.4)));
      /* ONE roll, drawn and dealt. There were two: the picture rolled for
       * a miss and the damage rolled again, so a bolt drawn wide could
       * still take your shield down and one drawn on target could do
       * nothing (2026-11-01). */
      /* This is the old roll for a shot AT YOU and is left as it is. A
       * shot at anything else is rolled on the system's seed
       * (wingfight.js shotAt, 2026-12-28). */
      var connects = Math.random() < chance;
      (G.beams = G.beams || []).push(shotFx(V.clone(sp.live.pos), V.clone(s.pos), s,
        gun === TRADER_GUN ? '#ffc46b' : elite ? '#c86bff' : sp.hunter ? '#9fe8ff' : cop ? '#8fd0ff' : '#ff8a76',
        npcShotVariety(sp, gun), now, !connects,
        { src: sp.live, t: t, look: npcShotLook(sp, gun), falloff: gun.falloff || 0, reach: d / gun.range }));
      if (connects) {
        damagePlayer(G, gun.dmg, hooks, gun, V.clone(sp.live.pos), sp);
      }
      else if (hooks && hooks.sound) hooks.sound('nearMiss');
    }
  }

  /* ---- the per-frame tick ----------------------------------------------- */
  function update(sys, G, t, dtSim, hooks) {
    initShip(G.ship);
    stepTorpGuard(G, t, hooks);

    // Shield regen, once things have been quiet for a moment.
    var s = G.ship;
    /* A SHIELD RUNG BY THE BRAKE (2026-12-21, shieldbrake.js). Astra asked
     * for a harder brake out of slipspace "at the cost of brightening or
     * lengthening the amount of time the shields respond to being impinged
     * upon by solar wind", and for the cost to be "Paid in shield". While
     * the ring lasts the shield does not recharge. The ring runs down here,
     * in game time, slower the harder the wind blows on her. The quiet
     * count below is NOT reset by the ring and goes on counting through
     * it, so the recharge starts as the ring ends (or when the quiet delay
     * is served, whichever is later), not a second delay after it. */
    var SBk = global.ShieldBrake;
    var rung = !!(SBk && SBk.ringing(s));
    if (rung) {
      var wnd = SBk.windAt(s.pos, sys, t);
      SBk.stepRing(s, wnd ? wnd.k : 0, Math.max(0, dtSim || 0));
      rung = SBk.ringing(s);
    }
    if (s.shield && s.shieldHp < MODULES.shield.cap) {
      /* QUIET IS COUNTED IN GAME TIME (2026-12-12 clock hunt). The delay
       * was read off the wall clock (`lastHitAt` is real milliseconds, for
       * the HUD's flashes) while the regeneration itself ran on dtSim, and
       * every NPC's delay on game time - so six seconds in pause or the
       * Esc menu bought the whole delay, for you and not for them. The
       * stamp still says WHEN you were last hit; how long it has been
       * quiet since is added up here, in the time the world ran. */
      if (s._shieldHitSeen !== s.lastHitAt) { s._shieldHitSeen = s.lastHitAt; s.shieldQuiet = 0; }
      s.shieldQuiet = (s.shieldQuiet || 0) + Math.max(0, dtSim || 0);
      if (s.shieldQuiet > MODULES.shield.regenDelay && !rung) {
        /* Times the shields channel and the generator's health
         * (systems.js): 1 whole and balanced, nothing at all from a
         * generator under a fifth. */
        var srate = global.ShipSystems ? global.ShipSystems.shieldRate(s) : 1;
        s.shieldHp = Math.min(MODULES.shield.cap, s.shieldHp + MODULES.shield.regen * srate * dtSim);
      }
    }
    /* And the same for everyone else, off the same two numbers, so there is
     * one shield in this game with two owners rather than two shields.
     * Cheap: it runs only over specs that have already been shot at, since
     * shieldMax is undefined until npcShield is called and npcShield is only
     * called by damageNpc. A sky full of ships nobody has fired on costs one
     * `undefined` test each. */
    var pats = sys.patrols || [];
    for (var rg = 0; rg < pats.length; rg++) {
      var rs = pats[rg];
      if (rs.dead || !(rs.shieldMax > 0)) continue;
      if (rs.shieldHp >= rs.shieldMax) continue;
      if (t < (rs.shieldIdleAt || 0)) continue;
      rs.shieldHp = Math.min(rs.shieldMax,
                             rs.shieldHp + MODULES.shield.regen * dtSim);
    }

    /* Player triggers: HELD, each weapon respecting its own cooldown.
     *
     * Two sources, or'd together, because they are the same trigger reached
     * two ways. On the keyboard, Shift splits Space between the groups
     * exactly as it already splits G (grid / gear), T (dock / match) and /
     * (flight mode / assist) — every letter was spoken for long before
     * weapons wanted a second one, and a modifier on a trigger you already
     * know beats a new letter you have to learn. On the mouse, main.js sets
     * G.trigger from the buttons in mouse-aim mode.
     *
     * Both groups can be held at once, and that is allowed rather than
     * merely tolerated: a beam group stripping the shield while a pulse
     * group works the hull is the loadout the shield model was built to
     * reward, and forbidding it here would quietly delete that build. */
    /* NOT WHILE THE WORLD IS STOPPED (2026-12-12 clock hunt): paused, the
     * game-time cooldown is satisfied once and stays satisfied, so a
     * trigger pulled in pause fired one real volley - rock cut, heat made -
     * into a frozen world. */
    if (G.panel === 0 && dtSim > 0) {
      var trig = G.trigger || {};
      var spaceHeld = !!G.keys[' '];
      /* The latch is a press that has not yet been seen by a frame. Read it
       * once and clear it, so a click too short to span a frame still fires
       * exactly one volley instead of none. */
      var wantA = trig.a || trig.aLatch || (spaceHeld && !G.keys.shift);
      var wantB = trig.b || trig.bLatch || (spaceHeld && G.keys.shift);
      trig.aLatch = false; trig.bLatch = false;
      if (wantA) fireGroup(sys, G, t, 'a', hooks);
      if (wantB) fireGroup(sys, G, t, 'b', hooks);
    }
    updateSink(G, t, hooks, sys);
    updateTurret(sys, G, t, hooks, dtSim);
    updateMissiles(sys, G, t, dtSim, hooks);
    if (global.MassDriver) global.MassDriver.update(sys, G, t, dtSim, hooks);
    updateCountermeasures(sys, G, t, dtSim, hooks);
    if (global.Mining) global.Mining.updateTorpedoes(sys, G, t, dtSim, hooks);
    updateNpcFire(sys, G, t, dtSim, hooks);

    updateNpcHeat(sys, G, t, dtSim, hooks);
    resolveHungSeeker(sys, G, t, hooks);

    updateDistress(sys, G, t, hooks);
    updateRescue(sys, G, t, dtSim, hooks);

    /* A witness's call, if it was neither bought nor intimidated away. */
    if (G.pendingReport && t >= G.pendingReport.at) {
      report(G, G.pendingReport.kind, { faction: G.pendingReport.fac }, hooks,
             'witnessed by ' + G.pendingReport.by, G.pendingReport.loot, G.pendingReport.anon);
      G.pendingReport = null;
    }

    // Distress calls that were started and never silenced.
    var patrols = sys.patrols || [];
    for (var i = patrols.length - 1; i >= 0; i--) {
      var sp = patrols[i];
      if (sp.dead) { patrols.splice(i, 1); sys._ships = null; continue; }
      if (sp.distressAt && t >= sp.distressAt) {
        /* The call goes on the air and the bounty is filed, in that order
         * and from one event. Before this, the second happened and the
         * first was only ever a word in a comment. */
        broadcastDistress(sys, G, t, sp, sp.distressKind || 'assault', hooks);
        report(G, sp.distressKind || 'assault', sp, hooks, 'distress call', sp.lootUnreported, sp.distressAnon);
        sp.lootUnreported = 0;
        sp.reported = sp.distressKind;
        sp.distressAt = null;
      }
      /* A pirate whose demand goes unanswered runs out of patience. Thirty
       * seconds of stalling is exactly long enough to have been trying to
       * escape, which is what most people who stall are doing. */
      if (sp.kind === 'pirate' && sp.mode === 'demand' && sp.modeSince > 30 &&
          !sp.hostileToPlayer) {
        sp.hostileToPlayer = true;
        sp.mode = 'attack';
        sp.demanding = false;
        if (hooks && hooks.say) hooks.say(sp.name + ' is done asking.', 5);
      }
      /* Police with a warrant do not inspect; they engage. */
      if (sp.kind === 'police' && sp.live && wantedHere(G, sp.faction) && !sp.hostileToPlayer) {
        sp.hostileToPlayer = true;
        sp.mode = 'attack';
        if (hooks && hooks.say) hooks.say(sp.name + ': "You are wanted. Cut thrust or be fired on."', 6);
      }
    }
    reapLifted(sys);

    // Old light fades.
    var nowS = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    if (G.beams) G.beams = G.beams.filter(function (b) { return b.until > nowS; });
    if (G.explosions) {
      var nowMs2 = nowS * 1000;
      G.explosions = G.explosions.filter(function (e) { return nowMs2 - e.at < (e.life || 900); });
    }
  }

  /* ---- piracy, from the player's side of the gun ------------------------ */
  function demandFrom(sys, G, t, contactState, what, hooks) {
    var s = G.ship;
    var spec = contactState.spec || liftTrader(sys, contactState, t);
    if (!spec) { if (hooks && hooks.say) hooks.say('No answer.', 3); return; }

    var armedThreat = !!s.gun || s.missiles > 0;
    var range = V.dist((spec.live ? spec.live.pos : contactState.pos), s.pos);
    if (range > 60) {
      if (hooks && hooks.say) hooks.say('Too far out to sound like a threat — close to under 60 km', 4);
      return;
    }

    /* The act itself is the crime, comply or not. Witnesses at the scene
     * report now; otherwise the victim's ten-second clock starts. */
    crime(sys, G, t, 'demand', spec, hooks);

    if (spec.kind === 'pirate') {
      if (hooks && hooks.say) hooks.say(spec.name + ' laughs on an open channel.', 4);
      spec.hostileToPlayer = true; spec.mode = 'attack';
      return;
    }
    if (spec.kind === 'police' || spec.kind === 'merc' || spec.kind === 'navy') {
      if (hooks && hooks.say) hooks.say(spec.name + ': "Wrong ship." Weapons hot.', 4);
      spec.hostileToPlayer = true; spec.mode = 'attack';
      return;
    }
    if (!armedThreat) {
      if (hooks && hooks.say) hooks.say(spec.name + ' scans you, finds no guns, and ignores you.', 4);
      spec.mode = 'breakoff';
      return;
    }

    /* A trader with a gun on it complies, resentfully — and a ship that has
     * already complied has nothing more to comply WITH. Both branches below
     * take from a store and leave it emptier, rather than reading a pure
     * function that cheerfully answers the same thing forever. That was not
     * a rounding error: a torn-out freighter paid its whole purse on every
     * demand, so one successful interdiction was an infinite bank and the
     * rest of the economy became optional. */
    if (what === 'cargo') {
      /* The same read point killNpc uses. Robbing a pirate alive and then
       * shooting it used to disagree about what it had aboard, because only
       * the death path ever invented a manifest. */
      var man = holdOf(sys, spec);
      var gave = 0, cargoLoot = 0, gone = [];
      for (var i = 0; i < man.length && gave < 2; i++) {
        var amount = man[i] && (man[i].qty || man[i].tonnes) || 0;
        if (!(amount > 0)) continue;
        /* A third of the hold, and THE LOT once a third stops being worth
         * arguing about. Without that last clause the round-up floor of one
         * tonne is never reached from above and the ship dribbles a canister
         * a demand forever — the cargo version of the purse bug, arrived at
         * by a different route. A ship down to its last couple of tonnes
         * hands them over; nobody haggles at gunpoint over one tonne. */
        var taken = Math.max(1, Math.round(amount * 0.35));
        if (amount - taken < 2) taken = amount;
        var fake = { pos: spec.live ? spec.live.pos : contactState.pos,
                     vel: spec.live ? spec.live.vel : contactState.vel,
                     fwd: { x: 0.3, y: 0.7, z: 0.2 } };
        global.Sim.dropCanister(sys, fake, man[i].cid, taken, t);
        gone.push({ cid: man[i].cid, qty: taken });
        /* WRITTEN BACK. What it dumped is off the manifest, so a second
         * demand takes a third of what is LEFT and the ship runs dry after a
         * few — and so that killing it afterwards spills the remainder
         * rather than the load it started with. The hold is one number and
         * every path that touches it now agrees. */
        if (man[i].qty !== undefined) man[i].qty -= taken;
        else man[i].tonnes = amount - taken;
        gave++;
        /* Cargo is loot too, at its base price (waste is worth nothing). */
        var ecoC = global.Economy && global.Economy.BY_ID ? global.Economy.BY_ID[man[i].cid] : null;
        cargoLoot += taken * Math.max(0, ecoC ? ecoC.base : 0);
      }
      chargeLoot(G, sys, t, spec, cargoLoot, hooks);
      toldOfWar(G, sys, spec, gone, t, hooks);
      /* Empty lines are dropped rather than left as zeroes, so "running
       * empty" is a real answer instead of a list of nothings. */
      for (var z = man.length - 1; z >= 0; z--) {
        if (!((man[z].qty || man[z].tonnes) > 0)) man.splice(z, 1);
      }
      /* And the drained hold is OWNED, on the spec, whichever list it came
       * off. A lifted trader's manifest lives on `spec.live`, which goes
       * away the moment the ship sleeps — parking the emptied array here is
       * what stops "I robbed you" from being forgotten by a nap. */
      spec.manifest = man;
      if (gave) jot(G, 'robbery', 'Made ' + theName(spec) + ' dump cargo worth about ' + Math.round(cargoLoot) + ' cr');
      if (hooks && hooks.say) {
        hooks.say(gave ? spec.name + ' dumps cargo and runs — scoop it before it drifts'
                       : spec.name + ' is running empty. Nothing to take.', 5);
      }
    } else if (spec.liftedFrom && global.Upkeep && global.Upkeep.eligible(spec.liftedFrom)) {
      /* A SCHEDULED TRADER'S ONE PURSE (upkeep.js, 2026-10-30): the number
       * her own screen shows. 'credits' is her cash box, a tenth of it;
       * 'account' is a transfer of all of it but what she needs to make
       * port. Astra: "give the option to take more than a shakedown, but
       * not everything, because that would mean they have nothing to get
       * to port." Either comes off her purse until she next settles with
       * her owners, so a ship you robbed has less to pay you with if you
       * are the one who answers her mayday. */
      var U = global.Upkeep, route = spec.liftedFrom;
      var how = what === 'account' ? 'account' : 'cash';
      var got = U.rob(G, sys, t, route, how);
      if (got > 0) {
        s.credits += got;
        chargeLoot(G, sys, t, spec, got, hooks);
        if (hooks && hooks.ledger) hooks.ledger((how === 'account' ? 'Transfer from the ' : 'Cash from the ') + spec.name + ' +' + got, 'robbery');
        else jot(G, 'robbery', (how === 'account' ? 'Transfer from the ' : 'Cash from the ') + spec.name + ' +' + got);
        if (hooks && hooks.say) {
          hooks.say(how === 'account'
            ? spec.name + ' transfers ' + got + ' cr. "That leaves us what it takes to make port, and not a credit more."'
            : spec.name + ' hands over the cash box: ' + got + ' cr.', 6);
        }
        /* Her master's memory of it is the crime's ('robbed', above). */
      } else if (hooks && hooks.say) {
        hooks.say(how === 'account'
          ? spec.name + ': "There is nothing above what we need to make port. Take that and we drift."'
          : spec.name + ': "The box is empty — you or somebody like you had it already."', 6);
      }
    } else {
      var cash = purseOf(sys, spec);
      if (cash > 0) {
        spec.purse = 0;
        s.credits += cash;
        chargeLoot(G, sys, t, spec, cash, hooks);
        jot(G, 'robbery', 'Took ' + cash + ' cr off ' + theName(spec));
        if (hooks && hooks.say) hooks.say(spec.name + ' transfers ' + cash + ' cr and runs.', 5);
      } else if (hooks && hooks.say) {
        /* Named as a second visit rather than as a refusal, because it is
         * not one — the ship is not defying you, it is broke. A player who
         * has just been paid should be told the well is dry, not left
         * clicking a button that silently does nothing. */
        hooks.say(spec.name + ' has already emptied its account. There is nothing left.', 5);
      }
    }
    spec.mode = 'breakoff';
  }

  /* ---- talking to a ship that is not a threat ----------------------------
   * Astra: "This might require the ability to hail other ships to ask for
   * directions, assistance or to trade?"
   *
   * It did, and the reason is the map. Once the chart is something you
   * assemble by flying, the other ships in the system are the only other
   * people who have BEEN anywhere - and asking them is both the obvious
   * thing a pilot would do and the cheapest chart in the game.
   *
   * Three intents, deliberately three rather than a dialogue tree: the tree
   * is the next piece of work and this is the shape it grows into. Each one
   * is a transaction with a price the player can see before pressing, which
   * is the same contract the port options already keep.
   *
   * A HOSTILE SHIP ANSWERS NONE OF THEM. Not as a rule written here - the
   * comms screen greys them out - but the guard is repeated at the bottom
   * of the stack anyway, because "the UI will not offer it" is not the same
   * statement as "it cannot happen".
   */
  var HAIL_RANGE_KM = 120;          // the transmitter, not the radar
  var ASSIST_FUEL_MAX = 8;          // t of hydrogen a passing ship will spare
  var ASSIST_MARKUP = 2.4;          // what a rescue costs out in the black
  /* The trade markups moved to shiptrade.js with the rest of the deal. */

  function hailRefusal(G, contact) {
    if (!contact || !contact.pos) return 'No channel open.';
    if (contact.hostile) return null;            // handled by the caller's wording
    var range = V.dist(contact.pos, G.ship.pos);
    if (range > HAIL_RANGE_KM) {
      return 'Out of transmitter range — close to under ' + HAIL_RANGE_KM + ' km.';
    }
    return null;
  }

  /* What this ship would sell you, and what it would take off your hands,
   * as a single line each way — the quick offer.
   *
   * THIS IS NOW A VIEW OF ShipTrade.board, not a second price list. It
   * used to compute its own prices off `com.base`, read the first line of
   * the manifest, and — the real bug — subtract a purchase from the
   * route's TEMPLATE manifest, so every later voyage of that line sailed
   * light for the rest of the session. All of that lives in shiptrade.js
   * now, with the record and standing gates Astra asked for; this keeps
   * the old shape for the callers and tests that still ask for one line.
   * Returns null when the hull will not trade at all, with the reason on
   * `ShipTrade.refusal`. */
  function hailTrade(G, contact, sys, t) {
    var ST = global.ShipTrade;
    if (!ST) return null;
    sys = sys || G.sys;
    t = t === undefined ? G.t : t;
    var b = ST.board(G, sys, t, contact);
    if (b.refusal) return null;
    var buy = null, sell = null, best = 0;
    for (var i = 0; i < b.rows.length; i++) {
      var r = b.rows[i];
      if (!buy && r.buyEach !== null) {
        var take = Math.min(6, ST.maxBuy(G, r));
        if (take >= 1) buy = { cid: r.cid, name: r.name, qty: take, each: r.buyEach };
      }
      if (r.sellEach !== null) {
        var give = Math.min(8, Math.floor(r.yours), b.room);
        if (give >= 1 && r.sellEach * give > best) {
          best = r.sellEach * give;
          sell = { cid: r.cid, name: r.name, qty: give, each: r.sellEach };
        }
      }
    }
    return { buy: buy, sell: sell };
  }

  /* Whether this ship can spare fuel, and what it wants for it. Gated on
   * the player actually being in trouble: a ship will not act as a floating
   * pump for somebody who simply did not want to fly to a port. */
  function hailAssist(G, contact) {
    var Eco = global.Economy;
    var s = G.ship;
    /* BOTH TANKS, whichever is short. The first version filled hydrogen
     * only — the jump tank — and said "you have fuel, we are not diverting"
     * to a ship with a full jump tank and no reaction mass, which is the
     * one that cannot move. Astra: "it needs to fill your jump fuel and
     * reaction mass." A passing ship spares a little of each, at the black
     * rate, up to ASSIST_FUEL_MAX of each. */
    var base = (Eco && Eco.BY_ID.hydrogen) ? Eco.BY_ID.hydrogen.base : 55;
    var each = Math.round(base * ASSIST_MARKUP);
    var jumpCap = s.fuelCap || 1, thrCap = s.thrusterCap || 1;
    var fuel = 0, thr = 0;
    if (s.fuel <= jumpCap * 0.3) {
      fuel = Math.min(ASSIST_FUEL_MAX, Math.max(1, Math.round(jumpCap * 0.5 - s.fuel)));
    }
    if ((s.thrusterFuel || 0) <= thrCap * 0.3) {
      thr = Math.min(ASSIST_FUEL_MAX, Math.max(1, Math.round(thrCap * 0.5 - (s.thrusterFuel || 0))));
    }
    if (fuel < 1 && thr < 1) return null;
    var tonnes = fuel + thr;
    return { tonnes: tonnes, fuel: fuel, thruster: thr, each: each, cost: each * tonnes,
             what: (thr ? thr + ' t reaction mass' : '') +
                   (thr && fuel ? ' + ' : '') +
                   (fuel ? fuel + ' t hydrogen' : '') };
  }

  /* DIRECTIONS, and this is the one that matters. A ship that has flown
   * somewhere knows what is there, and what it knows is exactly the kind of
   * knowing the chart trades in: whose flag flies over a system. So asking
   * is a free sheet for one system - and once asked, that ship has told you
   * what it knows, which is what `_told` records. The charts you buy at a
   * port are for everything else.
   *
   * It also names the nearest port it would recommend for what you are
   * carrying, because that is the other thing you would actually ask. */
  function hailDirections(G, sys, t, contact, hooks) {
    var said = [];
    var route = contact.route;
    var Galaxy = global.Galaxy;

    if (contact.to && contact.to.name) {
      said.push('running ' +
        ((contact.manifest && contact.manifest.length)
          ? (global.Economy && global.Economy.BY_ID[contact.manifest[0].cid]
              ? global.Economy.BY_ID[contact.manifest[0].cid].name.toLowerCase()
              : 'freight')
          : 'empty') +
        ' into ' + contact.to.name);
    }

    /* The sheet. One uncharted system within this ship's own reach, nearest
     * first, so the answer is somewhere you could actually go next. */
    var charted = null;
    if (Galaxy && G.galaxy && G.here && route && !route._told) {
      var best = null, bestD = Infinity;
      for (var i = 0; i < G.galaxy.stars.length; i++) {
        var st = G.galaxy.stars[i];
        if (st.id === G.here.id || (G.charted && G.charted[st.id])) continue;
        var d = Galaxy.distance3(st, G.here);
        if (d < bestD) { bestD = d; best = st; }
      }
      if (best) {
        route._told = true;
        G.charted = G.charted || {};
        G.charted[best.id] = true;
        charted = best;
      }
    }

    var text = contact.name + ': "' + (said.length ? said.join(', ') : 'nothing much') + '.';
    if (charted) {
      var fac = G.galaxy.factionById[charted.factionId];
      text += ' Came through ' + charted.name +
              (fac ? ' — that is ' + fac.name + ' space' : ' — nobody holds it, nothing there but the star') + '.';
    } else if (route && route._told) {
      text += ' Told you everything I know.';
    }
    text += '"';
    if (hooks && hooks.say) hooks.say(text, 7);
    return { charted: charted };
  }

  /* ---- RUMOURS ------------------------------------------------------------
   * Astra: "Rumors when hailing other ships, especially about trade deals?"
   *
   * A RUMOUR IS TRUE. That is the whole design, and it is the same rule the
   * starport signs keep: nothing in this game says a thing about the world
   * that the world does not then bear out. What a ship tells you is a FACT
   * it is in a position to know — its own two ports' markets first, because
   * those are the warehouses its crew have just walked through, and the
   * wider system only when its own run has nothing worth passing on. The
   * trade facts come from Economy.systemAnalysis, which is the trade
   * analyser's own arithmetic, so a rumour is a free, partial, one-line
   * reading off the instrument you could buy — and the non-trade ones read
   * off the patrol list and the port roster, which is what the radar and
   * the chart already show if you looked.
   *
   * PICKED, NOT ROLLED. Which fact a given ship passes on is hashed off the
   * route and the day, the same way its chatter line is, so hailing twice
   * does not shop for a better rumour and the same ship on the same day
   * says the same thing. Once told, a ship has told you — `_rumourDay` is
   * the same latch `_told` is for directions — and it has something new the
   * next day, because the markets will have moved by then. */
  var RUMOUR_DAY = 86400;

  function rumourFacts(G, sys, t, contact) {
    var Eco = global.Economy, facts = [];
    var mine = {};
    if (contact.from) mine[contact.from.id] = true;
    if (contact.to) mine[contact.to.id] = true;

    if (Eco && Eco.systemAnalysis) {
      var a = Eco.systemAnalysis(sys, t), i;
      /* Own ports first, and only the sharpest of each kind. */
      for (i = 0; i < a.shortages.length; i++) {
        var sh = a.shortages[i];
        if (!mine[sh.port.id]) continue;
        facts.push({ kind: 'shortage', weight: 3,
                     text: sh.port.name + ' is down to nothing on ' + sh.name.toLowerCase() +
                           ' — paying ' + Math.round(sh.bid) + ' a tonne' });
        break;
      }
      for (i = 0; i < a.excesses.length; i++) {
        var ex = a.excesses[i];
        if (!mine[ex.port.id]) continue;
        facts.push({ kind: 'excess', weight: 3,
                     text: ex.waste
                       ? ex.port.name + ' has drums stacked to the roof — they will pay you to take them'
                       : ex.port.name + ' cannot give ' + ex.name.toLowerCase() + ' away — ' +
                         Math.round(ex.ask) + ' a tonne' });
        break;
      }
      /* Then the fattest run anywhere under this star. */
      if (a.runs.length) {
        var r = a.runs[0];
        facts.push({ kind: 'run', weight: 2,
                     text: 'buy ' + r.name.toLowerCase() + ' at ' + r.from.name + ', sell it at ' +
                           r.to.name + ' — ' + Math.round(r.margin) + ' a tonne in it' });
      }
      /* And the sharpest shortage anywhere, if it was not theirs. */
      if (a.shortages.length && !mine[a.shortages[0].port.id]) {
        var s0 = a.shortages[0];
        facts.push({ kind: 'shortage', weight: 1,
                     text: 'heard ' + s0.port.name + ' is short of ' + s0.name.toLowerCase() });
      }
    }

    /* WHAT THE NEIGHBOURS ARE SAYING. A crew that has been to the next star
     * knows its markets as of now — but only stars whose systems already
     * exist in G.systemCache, because a rumour that generated a star system
     * to be true would be the most expensive sentence in the game. That is
     * every system the player has visited this career, which is also the
     * set a rumour about is worth hearing. Nearest charted neighbour with
     * a system in the cache; its sharpest shortage. */
    var Galaxy = global.Galaxy;
    if (Eco && Eco.systemAnalysis && G.systemCache && G.galaxy && G.here && Galaxy) {
      var near = null, nearD = Infinity;
      for (var gs = 0; gs < G.galaxy.stars.length; gs++) {
        var star = G.galaxy.stars[gs];
        if (star.id === G.here.id || !G.systemCache[star.id]) continue;
        var dd = Galaxy.distance3(star, G.here);
        if (dd < nearD) { nearD = dd; near = star; }
      }
      if (near) {
        var there = Eco.systemAnalysis(G.systemCache[near.id], t);
        if (there.shortages.length) {
          var ns = there.shortages[0];
          facts.push({ kind: 'abroad', weight: 1, star: near,
                       text: 'a crew in from ' + near.name + ' says ' + ns.port.name +
                             ' there is short of ' + ns.name.toLowerCase() });
        } else if (there.excesses.length) {
          var ne = there.excesses[0];
          facts.push({ kind: 'abroad', weight: 1, star: near,
                       text: 'a crew in from ' + near.name + ' says ' + ne.port.name +
                             ' there cannot shift its ' + (ne.waste ? 'drums' : ne.name.toLowerCase()) });
        }
      }
    }

    /* What is out there. Read off the same list the radar draws from. */
    var patrols = (sys && sys.patrols) || [], pirates = 0, cutters = 0, nearBody = null;
    for (var p = 0; p < patrols.length; p++) {
      var sp = patrols[p];
      if (sp.dead) continue;
      if (sp.kind === 'pirate') {
        pirates++;
        if (!nearBody && sp.rail && sp.rail.parent && sys.byId[sp.rail.parent]) {
          nearBody = sys.byId[sp.rail.parent];
        }
      } else if (sp.kind === 'police' || sp.kind === 'navy') cutters++;
    }
    if (pirates > 0) {
      facts.push({ kind: 'pirates', weight: 2,
                   text: pirates === 1 ? 'somebody is loitering' + (nearBody ? ' off ' + nearBody.name : '') +
                                         ' who is not on any timetable — keep your distance'
                                       : pirates + ' hulls working the lanes' +
                                         (nearBody ? ' around ' + nearBody.name : '') +
                                         ' that nobody dispatched' });
    } else if (cutters > 0) {
      facts.push({ kind: 'law', weight: 1,
                   text: 'the law is thick here — ' + cutters + ' on patrol, nobody has been robbed in weeks' });
    }
    return facts;
  }

  function hailRumour(G, sys, t, contact, hooks) {
    function talk(msg, secs) { if (hooks && hooks.say) hooks.say(msg, secs || 7); }
    var route = contact.route;
    var day = Math.floor(t / RUMOUR_DAY);
    if (route && route._rumourDay === day) {
      talk(contact.name + ': "That is all I have heard today."', 5);
      return { rumour: null, told: true };
    }
    var facts = rumourFacts(G, sys, t, contact);
    if (!facts.length) {
      talk(contact.name + ': "Quiet system. Nothing worth repeating."', 5);
      if (route) route._rumourDay = day;
      return { rumour: null };
    }
    /* Weighted pick off one hash, so it is the same answer all day. */
    var total = 0, i;
    for (i = 0; i < facts.length; i++) total += facts[i].weight;
    var h = RNG.hashString('rumour|' + ((route && route.id) || contact.name) + '|' + day);
    var roll = (h % 1000) / 1000 * total, pick = facts[0];
    for (i = 0; i < facts.length; i++) { roll -= facts[i].weight; if (roll <= 0) { pick = facts[i]; break; } }
    if (route) route._rumourDay = day;
    talk(contact.name + ': "' + pick.text.charAt(0).toUpperCase() + pick.text.slice(1) + '."', 8);
    return { rumour: pick };
  }

  /* The one entry point, so the comms screen never has to know which of
   * these is a transaction and which is conversation. */
  /* What a warship says when you call it. Three answers, in the order the
   * law would apply them: wanted, carrying, or neither. */
  function hailChallenge(G, sys, t, contact, hooks) {
    function talk(msg, secs) { if (hooks && hooks.say) hooks.say(msg, secs || 6); }
    var fac = contact.faction || null;
    var name = contact.name || 'the warship';

    if (fac && wantedHere(G, fac)) {
      talk(name + ': "We have your registration. Cut thrust and hold station."', 7);
      /* It does not chase — it does not have to. What it does is stop
       * pretending it has not seen you, which is what turns its watch from
       * a number in a file into something happening now. */
      contact.hostileToPlayer = true;
      contact.mode = 'attack';
      return { challenge: 'wanted', faction: fac };
    }

    var dirty = fac ? contrabandAboardFor(G, fac) : null;
    if (dirty) {
      talk(name + ': "You are inside our watch carrying ' + dirty.name.toLowerCase() +
           '. We are not customs. They are."', 7);
      return { challenge: 'contraband', cid: dirty.cid, faction: fac };
    }

    talk(name + ': "' + name + ', station keeping. You are logged. Keep it civil."', 6);
    return { challenge: 'clear', faction: fac };
  }

  /* The worst thing in the hold by this flag's own law, or null. Reads the
   * same severity table the customs search does, so a capital cannot
   * disagree with the port that would fine you. */
  function contrabandAboardFor(G, fac) {
    var Eco = global.Economy;
    var cargo = (G.ship && G.ship.cargo) || {};
    var worst = null;
    for (var cid in cargo) {
      if (!(cargo[cid] > 0)) continue;
      var sev = contrabandSeverity(G, cid, fac);
      if (!(sev > 0)) continue;
      if (!worst || sev > worst.severity) {
        worst = { cid: cid, severity: sev,
                  name: (Eco && Eco.BY_ID[cid] && Eco.BY_ID[cid].name) || cid };
      }
    }
    return worst;
  }

  /* A FLAGSHIP DOES NOT CHALLENGE YOU, IT ASSESSES YOU — which is the same
   * conversation from the other side of the law, and it answers the same
   * question a warship does: where do I stand with this hull. What it
   * offers instead of a warning is the mechanical fact that is worth
   * knowing from inside its shadow, and which nothing else in the game
   * will tell you: while it is here, a witness has a price. */
  function hailShadow(G, sys, t, contact, hooks) {
    function talk(msg, secs) { if (hooks && hooks.say) hooks.say(msg, secs || 6); }
    var name = contact.name || 'the flagship';
    var standing = (G.standing || {}).outlaw || 0;
    var hot = bountyTotal(G) > 0;

    if (standing >= INTIMIDATE_STANDING) {
      talk(name + ': "We know you. Anything you do out here, we did not see."', 7);
      return { shadow: 'made', standing: standing };
    }
    if (hot) {
      talk(name + ': "Somebody wants you. Out here that is a reference."', 7);
      return { shadow: 'wanted', standing: standing };
    }
    talk(name + ': "You are inside our arrangement. Witnesses here are for sale."', 7);
    return { shadow: 'notice', standing: standing };
  }

  function hailShip(G, sys, t, contact, intent, hooks) {
    function talk(msg, secs) { if (hooks && hooks.say) hooks.say(msg, secs || 5); }
    if (!contact) return null;
    if (contact.hostile) {
      talk(contact.name + ' does not answer.', 4);
      return null;
    }
    var refusal = hailRefusal(G, contact);
    if (refusal) { talk(refusal, 5); return null; }

    var s = G.ship;

    /* A CAPITAL ANSWERS IN A DIFFERENT REGISTER, and refusing the ordinary
     * three is most of the point. A warship is not a trader with spare
     * cargo, it is not a taxi with spare fuel, and it does not hand out
     * charts — but it will tell you exactly where you stand with it, which
     * is the one thing worth knowing from inside its watch.
     *
     * It reads as an instrument rather than as flavour for the same reason
     * the comms channel does: every word of it is a fact the law is about
     * to act on. */
    if (contact.cls === 'capital' || contact.kind === 'capital') {
      return contact.outlaw ? hailShadow(G, sys, t, contact, hooks)
                            : hailChallenge(G, sys, t, contact, hooks);
    }

    if (intent === 'directions') return hailDirections(G, sys, t, contact, hooks);
    if (intent === 'rumour') return hailRumour(G, sys, t, contact, hooks);

    if (intent === 'assist') {
      var offer = hailAssist(G, contact);
      if (!offer) {
        talk(contact.name + ': "You have fuel. We are not diverting."', 5);
        return null;
      }
      if (s.credits < offer.cost) {
        talk(contact.name + ': "' + offer.tonnes + ' t for ' + offer.cost +
             ' cr. You have not got it."', 6);
        return null;
      }
      s.credits -= offer.cost;
      if (offer.fuel) s.fuel = Math.min(s.fuelCap || s.fuel + offer.fuel, s.fuel + offer.fuel);
      if (offer.thruster) {
        s.thrusterFuel = Math.min(s.thrusterCap || offer.thruster, (s.thrusterFuel || 0) + offer.thruster);
        s.fuelOut = false;
      }
      if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
      talk(contact.name + ' pumps ' + offer.what + ' across for ' + offer.cost +
           ' cr. "Do not make a habit of it."', 6);
      return { fuel: offer.fuel, thruster: offer.thruster, cost: offer.cost };
    }

    if (intent === 'buy' || intent === 'sell') {
      var why = global.ShipTrade ? global.ShipTrade.refusal(G, sys, contact) : 'No channel open.';
      if (why) { talk(why, 6); return null; }
      var deal = hailTrade(G, contact, sys, t);
      if (!deal) return null;
      var line = intent === 'buy' ? deal.buy : deal.sell;
      if (!line) {
        talk(contact.name + (intent === 'buy' ? ': "Nothing aboard you could carry."'
                                             : ': "Nothing you have is worth our hold."'), 5);
        return null;
      }
      var res = global.ShipTrade.deal(G, sys, t, contact, line.cid,
                                      intent === 'buy' ? line.qty : -line.qty, hooks);
      if (!res.ok) return null;
      return intent === 'buy' ? { bought: res.cid, qty: res.qty, cost: res.total }
                              : { sold: res.cid, qty: res.qty, paid: res.total };
    }
    return null;
  }

  /* ---- what a port will sell you -----------------------------------------
   * Two axes, and they pull against each other. Both are already generated
   * — no new scale to keep in sync with anything.
   *
   *   port.market.dev   0..1, which generate.js calls in as many words
   *                     "this game's tech level under another name"
   *   sys.crimeScore    0..100, the number the contraband and scan code
   *                     already reads
   *
   * DEVELOPMENT GATES POWER. STANDING GATES ACCESS. CRIME OPENS A BACK DOOR.
   *
   * A developed port has the heavy classes and will not sell them to a
   * stranger; a lawful one will not sell weapons at all to someone it
   * wants. A high-crime port sells to anybody, asks nothing, and what it
   * has is junk. So the best gear needs you to be LIKED somewhere
   * developed, and being liked is exactly what a career of piracy costs —
   * which is the same bargain the rest of the crime system already runs on.
   *
   * Returns every catalogue item with a verdict, INCLUDING the ones you
   * cannot have, because "requires WARM standing with Halden Combine"
   * reads as a goal and a missing row reads as a bug. */
  /* ---- which hulls this dock actually has on the floor --------------------
   * Astra: "Stations which sell ships are orbital stations, and the higher
   * the technology level in system, the higher the chance of M and L size
   * hulls being available."
   *
   * TWO RULES, AND THEY ARE DIFFERENT IN KIND. The first is absolute: you
   * do not build, hold or hand over a starship on a planet's surface or in
   * a hole in a moon, so a surface port and an underground bay have no hull
   * list at all. That is geography, and it is the same reasoning that put
   * the fuel chain where it is.
   *
   * The second is a chance rather than a threshold, which is what Astra
   * asked for and is the better mechanic anyway: a well-developed port is
   * LIKELY to have a large hull on the floor, not guaranteed to. So finding
   * the ship you want is a reason to fly somewhere rather than a lookup,
   * and a modest port occasionally surprises you.
   *
   * DETERMINISTIC PER PORT AND WINDOW. Hashed rather than rolled, on the
   * same two-day window the mission board uses, so the floor does not
   * reshuffle itself while you are standing on it and a hull you flew four
   * jumps to buy is still there when you arrive. Small is always available
   * anywhere that sells at all — a yard with nothing on it is a yard that
   * wastes the trip. */
  var HULL_WINDOW = 2 * 86400;
  var HULL_ODDS = { S: 1.00, M: 0.35, L: 0.05 };
  var HULL_ODDS_PER_DEV = { S: 0.00, M: 0.55, L: 0.60 };

  /* WHERE A LARGE HULL CAN CHANGE HANDS. Not "where ships are sold" — every
   * port with a market sells ships, including a surface pad, which is where
   * most pilots buy their first one. What a pad cannot do is hand over a
   * Peregrine: a large hull is built in orbit, never lands, and has no way to
   * reach a strip on a planet's surface or a bay cut into rock. So the
   * gating is by SIZE at the port, not by the port wholesale. */
  function sellsHulls(port) {
    return !!(port && port.market);
  }

  function landsLarge(port) {
    return !!(port && !port.surface && !port.underground);
  }

  function hullChance(size, dev) {
    var base = HULL_ODDS[size];
    if (base === undefined) base = 0.35;
    var per = HULL_ODDS_PER_DEV[size] || 0;
    return Math.max(0, Math.min(1, base + per * (dev || 0)));
  }

  /* Stock turns over on a two-day clock and is a pure function of port,
   * hull and window — so a dock you flew back to an hour later has the same
   * ships on the floor, and one you come back to next week does not. */
  function hullOnFloor(port, hullId, t) {
    if (!sellsHulls(port)) return false;
    var h = HULLS[hullId];
    if (!h) return false;
    var size = h.size || 'M';
    /* Built to order or not at all: nobody keeps a liner, a bulk carrier
     * or a warship on the floor on the chance a stranger wants one. */
    if (h.orderOnly || h.military || size === 'XL') return false;
    if ((h.grey || h.syndicate) && !hullGate(global.Game, port, h).present) return false;
    if (size === 'S') return true;             // a small hull is always for sale
    if (size === 'L' && !landsLarge(port)) return false;
    var R = global.RNG;
    if (!R || !R.hashString) return true;
    var win = Math.floor((t || 0) / HULL_WINDOW);
    /* Effective development: a system your plants have built up stocks
     * better hulls. Asked of the live game because this signature never
     * carried G; only the dock you are at is ever asked. */
    var dev = effectiveDev(global.Game, port);
    var v = (R.hashString('hull|' + port.id + '|' + hullId + '|' + win) % 1000) / 1000;
    return v < hullChance(size, dev);
  }

  /* THE GREY HULLS' GATE (2026-10-20, Astra: Syndicate-gated). Is this
   * hull sold here at all (`present`), and if so, will they sell it to you
   * (`why` is the refusal, or null)? The same two gates the grey and the
   * Syndicate-issue guns pass through in stockAt:
   *   grey       only where corruption reaches minCorrupt;
   *   syndicate  only where the Syndicate holds the port, and only to a
   *              captain whose standing with `outlaw` reaches minStanding
   *              and whom they do not want. */
  /* Standing with the Syndicate as their own doors read it: your real
   * standing, plus the trust a paid tithe buys in this system (tithe.js). */
  function syndicateStanding(G) {
    var st = (G && G.standing && G.standing.outlaw) || 0;
    if (G && global.Tithe && G.sys) st += global.Tithe.standingBonus(G, G.sys, G.t || 0);
    return st;
  }

  function hullGate(G, port, h) {
    if (!h || !(h.grey || h.syndicate)) return { present: true, why: null };
    if (!port) return { present: false, why: 'only on the clamps' };
    if (h.syndicate) {
      if ((port.faction || 'civil') !== 'outlaw') return { present: false, why: 'the Syndicate sells these only in ports it holds' };
      if (G && wantedHere(G, 'outlaw')) return { present: true, why: 'they will not sell one to someone they want' };
      var st = syndicateStanding(G);
      if (st < (h.syndicate.minStanding || 0)) {
        return { present: true, why: 'needs ' + h.syndicate.minStanding + '+ standing with the Syndicate — you have ' + Math.round(st) };
      }
      return { present: true, why: null };
    }
    var sys = G && G.sys;
    var crime = sys ? effectiveCrime(G, sys) : 0;
    var corrupt = sys ? effectiveCorruption(G, sys.corruption !== undefined ? sys.corruption : crime) : 0;
    if (corrupt < (h.grey.minCorrupt || 0)) return { present: false, why: 'nobody sells a runner where the law cannot be bought' };
    return { present: true, why: null };
  }

  /* Everything this dock has today, in catalogue order. */
  function hullsAt(port, t) {
    var out = [];
    for (var id in HULLS) if (hullOnFloor(port, id, t)) out.push(id);
    out.sort(function (a, b) { return HULLS[a].price - HULLS[b].price; });
    return out;
  }

  /* ---- SHIPYARDS, AND WHAT ONLY THEY DO (2026-10-19) ---------------------
   * Astra: "only at shipyards can you get a customized L size ship." Asked
   * what customised means: BOTH — built to order (fittings, name and
   * colours chosen before she is handed over) AND refits: an L or XL hull's
   * fittings can be changed only at a shipyard. Anywhere else a large hull
   * is bought as she sits on the floor, with whatever the dock bolted to
   * her, and flown as she is until a yard can work on her.
   *
   * A shipyard is the port ROLE economy.js already rolls — the one that
   * sells alloys and robotics and has a scaffold on its model. */
  function isShipyard(port) {
    return !!(port && port.market && port.market.role === 'shipyard');
  }

  /* Where an XL hull can tie up at all: a port built to take her. */
  function takesXL(port) {
    if (!port || port.surface || port.underground) return false;
    if (fleetPort(port)) return true;
    var role = port.market && port.market.role;
    return role === 'shipyard' || role === 'highport';
  }

  /* The yard's cut of what you just spent, booked to whoever flies a flag
   * over it (Missions.patronage, 2026-11-10). A trade-in nets off first,
   * because what the yard took is what it took. */
  function patronFor(G, amount, what) {
    var M = global.Missions;
    if (!M || !M.patronage || !(amount > 0)) return;
    /* A purchase being tried on a copy of the ship (fitPreview, below) is
     * no custom brought to anybody (2027-01-01). */
    if (DRY_RUN) return;
    M.patronage(G, dockedPort(G), amount, what);
  }

  function dockedPort(G) {
    var s = G && G.ship;
    return (s && s.docked && G.sys && G.sys.byId) ? G.sys.byId[s.docked] || null : null;
  }

  /* WHY THIS YARD WILL NOT TOUCH THIS HULL'S FITTINGS, or null. Consumables
   * (seekers, sink charges) are not fittings and are sold anywhere. */
  function yardRefusal(G, hullId) {
    var id = hullId || (G && G.ship && G.ship.hullId) || 'talon';
    if (!bigHull(id)) return null;
    var port = dockedPort(G);
    /* Off the clamps there is no yard at all to refuse — and nothing in
     * the game offers a refit there; the suites fit hulls in the abstract. */
    if (!port || isShipyard(port)) return null;
    return 'only a shipyard refits a ' + sizeOf(id) + ' hull — she flies as she is until then';
  }

  /* WHY THIS YARD WILL NOT BUILD HER, or null. Military hulls are the
   * navy's own: the yard must belong to the faction that flies them, and
   * that faction must count you as one of its own (ALLIED for a cutter,
   * further for a capital), and must not want you. */
  function orderRefusal(G, port, hullId) {
    var h = HULLS[hullId];
    if (!h) return 'no such hull';
    if (!port) return 'only on the clamps';
    if (!isShipyard(port)) return 'only a shipyard builds to order';
    /* A SHIPYARD YOU FOUNDED builds up to L on one Crawler; an XL hull
     * needs two stitched together (stations.js stitch). Every other yard
     * is as it always was. */
    if (port.playerStation && sizeOf(hullId) === 'XL' && !port.xlYard) {
      return 'an XL hull needs an XL yard - stitch a second Crawler onto her';
    }
    var enc = lienRefusal(G);
    if (enc) return enc;
    var gate = hullGate(G, port, h);
    if (!gate.present || gate.why) return gate.why;
    if (h.military) {
      var fac = port.faction;
      if (!fac || fac === 'outlaw' || fac === 'civil') return 'a navy builds these, and this yard is nobody\'s navy';
      if (wantedHere(G, fac)) return 'they will not build a warship for someone they want';
      var st = (G.standing || {})[fac] || 0;
      var need = h.military.minStanding || 40;
      if (st < need) {
        var M = global.Missions;
        var band = M && M.standingLabel ? M.standingLabel(need).toUpperCase() : (need + '+');
        return 'needs ' + band + ' standing (' + need + '+) with the yard\'s navy — you have ' + Math.round(st);
      }
    }
    return null;
  }

  /* ---- A CRAWLER IN SOMEBODY'S COLOURS (2026-10-24) ---------------------
   * Astra: "Player crawlers can have syndicate livery if they're operating
   * for the Syndicate." Asked what makes it so: commissioned in their
   * colours — ordered, or repainted, at a yard the Syndicate holds, to a
   * captain they trust as far as they trust an Enforcer's (40) — and it
   * stays Syndicate until it is repainted. The same for a navy, at that
   * navy's own yard, to a captain it counts as ALLIED (40, the Cutter's
   * line). The livery is the model the hull wears outside (crawler_navy,
   * crawler_syndicate) and the colours of the room inside (shipdeck.js).
   *
   * `livery` on a ship is null (civilian), 'navy' or 'syn' — the same
   * three words the station art uses (render.js LIVERY_SUFFIX). */
  var LIVERY_HULLS = { crawler: true };
  var LIVERY_NAMES = { civ: 'civilian', navy: 'navy', syn: 'Syndicate' };
  var LIVERY_STANDING = 40;
  var REPAINT_PRICE = 4000;

  function liveryRefusal(G, port, livery) {
    if (!livery || livery === 'civ') return null;
    if (!port) return 'only on the clamps';
    if (!isShipyard(port)) return 'only a shipyard paints a hull in a faction\'s colours';
    var fac = port.faction || 'civil';
    if (livery === 'syn') {
      if (fac !== 'outlaw') return 'only a yard the Syndicate holds puts a hull in their colours';
      if (G && wantedHere(G, 'outlaw')) return 'they will not put their colours on someone they want';
      var st = syndicateStanding(G);
      if (st < LIVERY_STANDING) return 'needs ' + LIVERY_STANDING + '+ standing with the Syndicate — you have ' + Math.round(st);
      return null;
    }
    if (livery === 'navy') {
      if (fac === 'outlaw' || fac === 'civil') return 'only a navy\'s own yard paints a hull in its colours';
      if (G && wantedHere(G, fac)) return 'they will not put their colours on someone they want';
      var sn = (G && G.standing && G.standing[fac]) || 0;
      if (sn < LIVERY_STANDING) return 'needs ' + LIVERY_STANDING + '+ standing with the yard\'s navy — you have ' + Math.round(sn);
      return null;
    }
    return 'no such livery';
  }

  /* Repaint the ship under your hands. Returns { ok, why, cost }. */
  function repaintLivery(G, livery) {
    var s = G && G.ship;
    if (!s || !LIVERY_HULLS[s.hullId]) return { ok: false, why: 'only a Crawler wears a faction\'s livery' };
    var want = livery === 'civ' ? null : livery;
    if ((s.livery || null) === want) return { ok: false, why: 'she is already in those colours' };
    var port = dockedPort(G);
    if (!port || !isShipyard(port)) return { ok: false, why: 'only a shipyard repaints a hull' };
    var why = liveryRefusal(G, port, livery);
    if (why) return { ok: false, why: why };
    if ((s.credits || 0) < REPAINT_PRICE) return { ok: false, why: 'a repaint is ' + REPAINT_PRICE + ' cr' };
    s.credits -= REPAINT_PRICE;
    patronFor(G, REPAINT_PRICE, 'paint');
    s.livery = want;
    /* Faction colours are the faction's: a navy livery remembers whose. */
    s.liveryFaction = want === 'navy' ? port.faction : (want === 'syn' ? 'outlaw' : null);
    return { ok: true, cost: REPAINT_PRICE, livery: want };
  }

  /* Everything a shipyard will build to order, each with a verdict — a
   * locked warship is a goal, a missing one a bug. */
  function orderList(G, port) {
    var out = [];
    if (!isShipyard(port)) return out;
    /* EVERY hull, since 2026-10-20: each one has a build price (Astra:
     * "a cost to build, to buy"), so a shipyard will build any of them. A
     * grey hull this yard does not deal in at all is left off the list
     * rather than shown locked — the yard would not admit to it. */
    for (var id in HULLS) {
      var hg = hullGate(G, port, HULLS[id]);
      if (!hg.present) continue;
      out.push({ id: id, why: orderRefusal(G, port, id) });
    }
    out.sort(function (a, b) { return HULLS[a.id].price - HULLS[b.id].price; });
    return out;
  }

  /* WHAT A HULL ON THE FLOOR COMES WITH, and at what share of list. */
  var STOCK_GEAR_SHARE = 0.9;
  /* BUY = OUTFITTED (Astra, 2026-10-20: "Build = bare, Buy = outfitted").
   * A hull off the floor comes with her DEFAULT OUTFIT — `HULL_STOCK`,
   * the maker's own fit, the same on every floor — and the gear is in the
   * price at nine tenths, as a package. This replaced a fit the dock
   * rolled out of its own shelf, which made the same hull a different
   * ship at every port and left the yard unable to say what she came with.
   * (`G`, `port` and `t` are kept in the signature for the callers.) */
  function stockFit(G, port, hullId, t) {
    var probe = standardProbe(hullId);
    var r = fitStock(probe);
    return { fit: probe.fit, gear: r.cost, items: r.added };
  }

  /* Seven tenths, the trade-in fraction, for gear handed in with a hull —
   * the same number Fleet.resale uses, so the two ways of getting rid of a
   * fitting agree. */
  var TRADE_IN = 0.7;
  function gearValue(ship, exceptKeys) {
    var v = 0, list = fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      if (exceptKeys && exceptKeys[list[i].key]) continue;
      v += Math.round((list[i].item.price || 0) * TRADE_IN);
    }
    return v;
  }

  /* THE ORDER SHEET, checked. `fit` maps the new hull's slot keys to either
   * a catalogue id (bought new from this yard) or 'own:<old key>' (moved
   * across from the ship you arrive in — only when trading her in). Returns
   * the fit, what it costs, and why not, without touching anything. */
  function quoteOrder(G, port, hullId, order) {
    var s = G.ship, h = HULLS[hullId];
    var keep = !!(order && order.keep);
    var why = orderRefusal(G, port, hullId);
    var probe = { hullId: hullId, fit: {} };
    var buy = 0, reused = {}, moved = {};
    var shelf = {};
    stockAt(G, port).forEach(function (e) { if (e.available) shelf[e.item.id] = true; });
    var want = (order && order.fit) || {};
    var keys = slotKeys(probe);
    for (var i = 0; i < keys.length && !why; i++) {
      var pick = want[keys[i]];
      if (!pick) continue;
      var id = pick;
      if (String(pick).indexOf('own:') === 0) {
        var from = pick.slice(4);
        if (keep) { why = 'a ship you keep keeps her gear'; break; }
        if (reused[from]) { why = 'that fitting is already going somewhere else'; break; }
        id = fitMap(s)[from];
        if (!id || !EQUIPMENT[id]) { why = 'nothing in your ' + from; break; }
        reused[from] = true;
        moved[from] = keys[i];
      } else {
        if (!EQUIPMENT[id]) { why = 'no such fitting'; break; }
        if (!shelf[id]) { why = EQUIPMENT[id].name + ' is not on this yard\'s shelf'; break; }
        buy += EQUIPMENT[id].price || 0;
      }
      var v = canFit(probe, id, keys[i]);
      if (!v.ok) { why = EQUIPMENT[id].name + ': ' + v.why; break; }
      probe.fit[keys[i]] = EQUIPMENT[id].id;
    }
    var from0 = HULLS[(s && s.hullId) || 'talon'];
    var credit = keep ? 0 : Math.round(from0.price * TRADE_IN) + gearValue(s, reused);
    var cost = h ? h.price + buy - credit : 0;
    if (!why && cost > 0 && (s.credits || 0) < cost) why = 'need ' + cost + ' cr';
    /* A commissioned hull is handed over days from now, empty, and what is
     * in your hold today flies on in the ship you are in. */
    if (!why && !(order && order.commission) && global.Sim && global.Sim.cargoMass(s) > h.cargoCap) {
      why = 'hold too small for your cargo — sell some first';
    }
    return { ok: !why, why: why, fit: probe.fit, moved: moved, cost: cost,
             hull: h ? h.price : 0, gear: buy, credit: credit, summary: fitSummary(probe) };
  }

  /* Paint a buyer can choose at a shipyard: a hull colour and a trim. Named,
   * because "#3b6e8f" is not a colour anybody asks a yard for. */
  var PAINTS = [
    { id: 'yard',     name: 'yard grey',      hex: null },
    { id: 'navy',     name: 'deep navy',      hex: '#22406e' },
    { id: 'crimson',  name: 'crimson',        hex: '#8f2630' },
    { id: 'forest',   name: 'forest green',   hex: '#2f6040' },
    { id: 'ochre',    name: 'ochre',          hex: '#a8781f' },
    { id: 'violet',   name: 'violet',         hex: '#5d3b86' },
    { id: 'teal',     name: 'teal',           hex: '#1f7a7a' },
    { id: 'sand',     name: 'sandstone',      hex: '#c9b48a' },
    { id: 'white',    name: 'hospital white', hex: '#e6e9ec' },
    { id: 'black',    name: 'matte black',    hex: '#1d1f24' },
    { id: 'orange',   name: 'hazard orange',  hex: '#d0641c' }
  ];
  var PAINT_BY_ID = {};
  PAINTS.forEach(function (p) { PAINT_BY_ID[p.id] = p; });

  /* Is this dock a warship? `fleet` is set by Economy.siteFleetCarrier when
   * it converts a port into the navy's own, and the role name follows it —
   * asked in one place so nothing downstream has to know which of the two
   * fields is the truth. */
  function fleetPort(port) {
    if (!port) return false;
    if (port.fleet) return true;
    return !!(port.market && port.market.role === 'carrier');
  }

  function stockAt(G, port) {
    var out = [];
    if (!port) return out;
    var dev = effectiveDev(G, port);
    var sys = G.sys;
    var crime = effectiveCrime(G, sys);
    /* A GREY MARKET IS A MARKET, and that is why it reads corruption rather
     * than permissivity.
     *
     * The original gate was `crimeScore >= 60` — the law looks the other
     * way, so somebody will sell you a gun. But permissivity is high in an
     * Anarchy for the opposite reason to why it is high in a Patronage
     * state: one has bought its police, the other has none. Only the first
     * of those has a supply chain, a shopfront and somebody whose job it is
     * to have three of a thing in the back.
     *
     * Measured on seed `kawartha`: the old gate caught 19% of systems and
     * ALL FIVE ANARCHIES. Corruption >= 60 catches 33% of systems and not
     * one of them. That is the whole argument in two numbers — the wider
     * net is also the more discriminating one, because it is finally asking
     * the right question. A third of ports is right for the place a
     * fugitive rearms: cut off from developed space, you still have to be
     * able to FIND one.
     *
     * Falls back to permissivity for a system generated before corruption
     * existed, so nothing that predates the two-axis split breaks.
     *
     * Reads EFFECTIVE corruption, base plus whatever the player has bribed
     * onto it — see the corruption-lever section above `bribePort`. A
     * bribe that could not open this shelf would not be much of a bribe. */
    var corrupt = effectiveCorruption(G, (sys && sys.corruption !== undefined) ? sys.corruption : crime);
    var fac = port.faction || 'civil';
    var standing = fac === 'outlaw' ? syndicateStanding(G) : (G.standing || {})[fac] || 0;
    var hot = wantedHere(G, fac);
    var facName = (sys && sys.factions || []).filter(function (f) {
      return f.id === fac;
    })[0];
    facName = (facName && facName.name) || 'the locals';

    for (var id in EQUIPMENT) {
      var it = EQUIPMENT[id];
      /* ONE THING, ONE ENTRY (2027-01-01). The table keeps every id the
       * game has shipped as a second name for the same object (LEGACY_GUN:
       * pulse and c1pulse are phpulse), so an old save still means
       * something, and this loop walks the table's NAMES: a port listed
       * the photon pulse laser three times, the pion intermittent three
       * times, nine guns twenty times between them. They were never three
       * in stock (a port's stock has no count) nor three offers (one
       * object, one price): the same line read out under each of its
       * names. A thing is stocked under its own id. */
      if (it.id !== id) continue;
      /* Some things are not for sale anywhere at any price — see the
       * forged transponder. A shelf that listed it with a reason would be
       * advertising the Syndicate's chain to somebody who has not run it. */
      if (it.unlisted) continue;
      var verdict = null;

      if (it.restricted) {
        /* SYNDICATE OR NAVY ONLY (Astra, 2026-11-02: "mass drivers are a
         * syndicate/navy only weapon"). On the Syndicate's own turf, once
         * they trust you, as their issue gear is sold; in lawful space only
         * where the navy keeps an armoury — a fleet carrier, or a shipyard
         * in a system with a naval garrison — and only to someone that
         * faction trusts as far. Anywhere else it is not on the shelf at
         * all: a listing with a reason would be a shop window into an
         * armoury you cannot walk into. */
        if (fac === 'outlaw') {
          if (hot) verdict = 'they will not arm someone they want';
          else if (syndicateStanding(G) < SYNDICATE_TRUST) verdict = 'needs ' + SYNDICATE_TRUST + '+ standing with the Syndicate';
        } else {
          var armoury = fleetPort(port) ||
                        (port.market && port.market.role === 'shipyard' && global.Economy && global.Economy.navyPresent && global.Economy.navyPresent(sys));
          if (!armoury) continue;
          if (hot) verdict = 'they will not arm someone they want';
          else if (standing < RESTRICTED_STANDING) {
            verdict = 'navy issue - needs ' + (global.Missions ? global.Missions.standingLabel(RESTRICTED_STANDING).toUpperCase() : RESTRICTED_STANDING + '+') +
                      ' standing with ' + facName;
          }
        }
      } else if (it.syndicate) {
        /* Syndicate-issue goods exist only where the Syndicate itself is
         * the landlord, and only once THEY trust you — a different
         * faction's standing has no say here, which is the whole point:
         * a made friend of the Allies who has never met the Syndicate
         * should not see this gun, and a career criminal the Allies want
         * dead on sight should, provided the mob likes them. */
        if (fac !== 'outlaw') continue;                // not their turf
        var outlawStanding = syndicateStanding(G);
        if (hot) {
          verdict = 'they will not arm someone they want';
        } else if (outlawStanding < (it.minStanding || 0)) {
          verdict = 'needs ' + (it.minStanding || 0) + '+ standing with the Syndicate';
        }
      } else if (it.grey) {
        /* Grey-market goods exist only where somebody can be bought. */
        if (corrupt < (it.minCorrupt || 0)) continue;  // not stocked at all here
        if (crime < (it.minCrime || 0)) continue;
      } else {
        /* A FLEET CARRIER IS NOT A SMALL PORT, whatever its development
         * reading says. Astra: "those carrier shipstations, they're
         * basically floating cities." The number generate.js writes there
         * is about the civilian economy that grew around the hull, and a
         * warship's own stores have nothing to do with it — a carrier
         * moored off a mining head still has the armoury it sailed with.
         *
         * So the development gate is waived and the STANDING gate is not,
         * which is the same trade the rest of this function runs on stated
         * the other way round: the best kit in the game is somewhere the
         * navy keeps it, and the navy sells to people it already trusts.
         * Additive — nothing stops being available anywhere it was. */
        if (!fleetPort(port) && dev < (it.minDev || 0)) continue;
        var armed = it.kind === 'gun' || it.kind === 'turret';
        if (hot && armed) {
          verdict = 'they will not arm someone they want';
        } else if (standing < (it.minStanding || -100)) {
          var band = global.Missions
            ? global.Missions.standingLabel(it.minStanding).toUpperCase()
            : (it.minStanding + '+');
          verdict = 'needs ' + band + ' standing with ' + facName;
        }
      }
      out.push({ item: it, available: !verdict, why: verdict });
    }

    out.sort(function (a, b) {
      var sa = SLOT_ORDER.indexOf(a.item.slot), sb = SLOT_ORDER.indexOf(b.item.slot);
      if (sa !== sb) return sa - sb;
      return (a.item.price || 0) - (b.item.price || 0);
    });
    return out;
  }

  /* ---- money: repair, outfitting, hulls --------------------------------- */

  /* A blown console screen is part of the damage, so it is part of the
   * bill. 240 credits a panel: enough to notice on a bad day, never enough
   * to strand you — the thing that strands you is the hull. */
  var PANEL_REPAIR = 240;

  function deadPanelCount(G) {
    var n = 0, d = (G && G.deadPanels) || {};
    for (var k in d) if (d[k]) n++;
    return n;
  }

  /* AND THE SYSTEMS (systems.js, 2026-11-09). A field patch at the life
   * support console stops at seven tenths; the yard is what makes a system
   * whole, and it is on the same invoice as the hull. */
  function systemsRepairCost(ship) {
    return global.ShipSystems ? global.ShipSystems.yardCost(ship) : 0;
  }

  /* SCARS UNTIL A YARD (2026-12-21). Astra: "ship scars remain until
   * repairs are done at a space port." A hull her crew mended from outside
   * is sound and still scorched, so the yard has something to bill for:
   * stripping and refinishing the plating (Scars.refinishCost). Nothing is
   * added while the hull itself needs repair, since that bill covers it. */
  function refinishCost(ship) {
    return global.Scars ? global.Scars.refinishCost(ship, ship.hullHp, ship.hullMax) : 0;
  }
  function repairCost(ship, G) {
    return Math.round((ship.hullMax - ship.hullHp) * 9) + deadPanelCount(G) * PANEL_REPAIR +
           systemsRepairCost(ship) + refinishCost(ship);
  }

  function repair(G) {
    var cost = repairCost(G.ship, G);
    if (!cost) return 0;
    if (G.ship.credits < cost) return -cost;
    G.ship.credits -= cost;
    patronFor(G, cost, 'repairs');
    G.ship.hullHp = G.ship.hullMax;
    if (global.Scars) global.Scars.clear(G.ship);   // the yard strips the soot with the damage
    G.deadPanels = {};                 // the screens come back with the hull
    G.hullWarned = false;
    if (global.ShipSystems) {
      global.ShipSystems.yardRepair(G.ship);
      if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(G.ship);   // a mended drive pushes again
    }
    return cost;
  }

  /* Buy a catalogue item straight into a slot. Returns a result object with
   * a reason, which is what the yard wants; buyOutfit below keeps the older
   * numeric contract for everything that already calls it. */
  function buyEquipment(G, id, key) {
    var s = G.ship, item = EQUIPMENT[id];
    if (!item) return { ok: false, why: 'no such equipment' };
    /* ENCUMBERED COLLATERAL. A yard will not bolt value onto a hull
     * somebody else has a claim on. Cargo trade is deliberately left open —
     * it is the one thing that clears the debt, and closing it too would
     * turn a bill into a soft game over. */
    var enc = lienRefusal(G);
    if (enc) return { ok: false, why: enc };
    /* A LARGE HULL IS REFITTED AT A SHIPYARD (2026-10-19). */
    var yr = yardRefusal(G);
    if (yr) return { ok: false, why: yr };
    /* A DRIVE INTO A FULL BAY IS A TRADE-IN. A free drive slot takes it as
     * a second drive; otherwise it replaces the weakest one fitted, and
     * that one goes back to the yard at RESALE. Without this the old drive
     * was simply overwritten — paid for and gone. */
    var tradeIn = 0, oldKey = null;
    if (item.kind === 'cruisedrive' && !key) {
      key = firstFreeSlot(s, 'drive');
      if (!key) {
        var ds = cruiseDrives(s).slice().sort(function (a, b) {
          return driveFactor(a.item, s) - driveFactor(b.item, s) || (a.item.price - b.item.price);
        });
        if (ds.length) { key = ds[0].key; oldKey = key; }
      }
    }
    /* The slipspace bay is never empty, so its drive is always a trade-in
     * too (THE SLIPSPACE BAY) - the standard one included, at the same
     * RESALE as anything else, since it was in the hull's price. */
    if (item.slot === 'core' && !key) key = 'core0';
    if ((item.kind === 'cruisedrive' || item.slot === 'core') && key && fitMap(s)[key]) {
      var old = EQUIPMENT[fitMap(s)[key]];
      if (old && old.id === item.id) return { ok: false, why: item.name + ' is already fitted there' };
      if (old) tradeIn = Math.round((old.price || 0) * RESALE);
      oldKey = key;
    }
    var net = item.price - tradeIn;
    if (s.credits < net) {
      return { ok: false, why: 'need ' + net + ' cr' + (tradeIn ? ' after trade-in' : ''), short: net - s.credits };
    }
    var v = fitItem(s, id, key);
    if (!v.ok) return v;
    s.credits -= net;
    patronFor(G, net, 'outfitting');
    return { ok: true, key: v.key, cost: net, item: item, tradeIn: tradeIn, replaced: oldKey ? true : false };
  }

  /* What buying drive `id` would do, without doing it — for the yard row:
   * which slot, the trade-in, the net price, and the top speed after (in
   * c, for the ship as loaded now). Mirrors buyEquipment's choice of slot. */
  function drivePreview(G, id) {
    var s = G.ship, item = EQUIPMENT[id];
    if (item && item.slot === 'core') return corePreview(s, item);
    if (!item || item.kind !== 'cruisedrive') return null;
    var key = firstFreeSlot(s, 'drive'), tradeIn = 0, replaces = null;
    if (!key) {
      var ds = cruiseDrives(s).slice().sort(function (a, b) {
        return driveFactor(a.item, s) - driveFactor(b.item, s) || (a.item.price - b.item.price);
      });
      if (!ds.length) return { ok: false, why: 'this hull has no drive slot' };
      key = ds[0].key; replaces = ds[0].item;
      if (replaces.id === id) return { ok: false, why: 'already fitted', key: key };
      tradeIn = Math.round((replaces.price || 0) * RESALE);
    }
    var probe = { hullId: s.hullId, cargo: s.cargo, mass: s.mass, fit: {} };
    for (var k in fitMap(s)) probe.fit[k] = fitMap(s)[k];
    probe.fit[key] = item.id;
    return { ok: true, key: key, replaces: replaces, tradeIn: tradeIn,
             net: item.price - tradeIn, topC: cruiseTopC(probe), nowC: cruiseTopC(s) };
  }

  /* The same for the slipspace bay: what it replaces, the trade-in, the
   * net price, and the reach a tank gives before and after (Slipspace
   * rangeFactor, for her as loaded now). */
  function corePreview(s, item) {
    var old = EQUIPMENT[fitMap(s).core0];
    if (old && old.id === item.id) return { ok: false, why: 'already fitted', key: 'core0' };
    var tradeIn = old ? Math.round((old.price || 0) * RESALE) : 0;
    var probe = { hullId: s.hullId, dryMass: s.dryMass, fuel: s.fuel, thrusterFuel: s.thrusterFuel,
                  milFuel: s.milFuel, milArmed: s.milArmed, cargo: s.cargo, fit: {} };
    for (var k in fitMap(s)) probe.fit[k] = fitMap(s)[k];
    probe.fit.core0 = item.id;
    var rf = Slip && Slip.rangeFactor ? Slip.rangeFactor : function () { return 1; };
    return { ok: true, key: 'core0', replaces: old || null, tradeIn: tradeIn,
             net: item.price - tradeIn, reachNow: rf(s), reachAfter: rf(probe), core: true };
  }

  /* ---- WHAT A PURCHASE WOULD CHANGE (2027-01-01) ---------------------------
   * The owner's decision of 2026-12-31: the yard's card says what fitting,
   * selling or trading in for the thing under the cursor would change on
   * the ship, each as a signed number, green for a gain and red for a loss.
   *
   * WORKED OUT BY MAKING THE PURCHASE, ON A COPY. drivePreview and
   * corePreview, above, each rebuild one consequence of one kind of
   * purchase by hand (a probe ship, the new drive put in its slot), and
   * that is the shape that drifts: a third kind of item, or a rule added
   * to fitItem, and the card says one thing while the till does another.
   * So nothing is modelled here. `act(g)` is the same call the yard's
   * button makes (buyEquipment, sellFitted, buyHull), handed a game whose
   * ship is a copy of the real one; the figures are read off the copy
   * before and after by the one function, shipFigures. A test holds every
   * row of every shelf in a system to the real purchase
   * (test/yardshelf.test.js).
   *
   * The copy is given a purse that cannot run short: what a thing would do
   * to her does not depend on whether it can be afforded today, and the
   * row already says how short the purse is. Every other refusal stands,
   * in its own words (doctrine 5), and a refused purchase has no figures.
   *
   * Nothing of the real game is touched: `g` inherits from G, so a field
   * the purchase WRITES lands on g; the one thing it reaches through to
   * (patronage, on the faction's books) is stood down by DRY_RUN. Trading
   * a hull in with `keep` would park the old one in G.fleet, so a hull is
   * previewed as the trade-in, which parks nothing. */
  var DRY_RUN = 0;
  /* The figures a pilot weighs a ship by. `better` is the direction that
   * is good for her: every one of these is better for being bigger. */
  var FIGURES = [
    { id: 'hull',   label: 'Hull',          unit: '',     dp: 0, better: 1 },
    { id: 'shield', label: 'Shield',        unit: '',     dp: 0, better: 1 },
    { id: 'reach',  label: 'Jump reach',    unit: ' ly',  dp: 1, better: 1, note: 'fuel aboard' },
    { id: 'reachFull', label: 'Jump reach', unit: ' ly',  dp: 1, better: 1, note: 'tank full', twin: 'reach' },
    { id: 'cruise', label: 'Top speed',     unit: 'c',    dp: 1, better: 1, note: 'cruise' },
    { id: 'power',  label: 'Free power',    unit: ' MW',  dp: 1, better: 1 },
    { id: 'mass',   label: 'Free fit mass', unit: ' t',   dp: 1, better: 1 },
    { id: 'accel',  label: 'Acceleration',  unit: ' m/s²', dp: 1, better: 1, note: 'as she is loaded' },
    { id: 'hold',   label: 'Hold',          unit: ' t',   dp: 0, better: 1 }
  ];
  function shipFigures(ship) {
    var sum = fitSummary(ship), Gx = global.Galaxy;
    /* Reach on a FULL tank: the tank's level today is not a property of
     * the ship, and two hulls are not compared by which was fuelled last. */
    /* TWO REACHES, NOT ONE (2027-01-01, the second review). The full tank
     * was the only reach given, under the bare words "Jump reach", and the
     * card was wrong about the purchase itself: a hull trade carries the
     * fuel aboard across into a bigger, heavier ship, so a full Talon
     * (37 t) traded for a Longhaul (37 t in a tank of 100) was told
     * "+7.4 ly" in green while the range she left the yard with fell from
     * 24.3 ly to 15.6. Both are true and the pilot needs both: what the
     * purchase does to the range on the chart today (`reach`, the fuel
     * aboard, which is Galaxy.maxRange of the ship as she is), and what
     * she will reach once the tank is filled (`reachFull`). figureDeltas
     * prints one line where the two agree and names each where they do
     * not. */
    var full = {};
    for (var k in ship) full[k] = ship[k];
    full.fuel = ship.fuelCap || 0;
    return {
      hull: ship.hullMax || 0,
      shield: ship.shield ? MODULES.shield.cap : 0,
      reach: Gx && Gx.maxRange ? Gx.maxRange(ship) : 0,
      reachFull: Gx && Gx.maxRange ? Gx.maxRange(full) : 0,
      cruise: cruiseTopC(ship),
      /* With the survey switch on, as the yard's budget bar judges it. */
      power: sum.powerFreeOn !== undefined ? sum.powerFreeOn : sum.powerFree,
      mass: sum.massFree,
      accel: (ship.maxAccel || 0) * 1000,       // km/s² to m/s²
      hold: ship.cargoCap || 0
    };
  }
  /* A copy deep enough that nothing the purchase writes reaches the ship:
   * plain data only, which is all a ship is made of. A field whose name
   * starts with an underscore is a cache (the cockpit's mesh) and is not
   * carried. */
  function copyShip(v, depth) {
    if (!v || typeof v !== 'object') return v;
    if ((depth || 0) > 12) return null;
    if (Array.isArray(v)) return v.map(function (x) { return copyShip(x, (depth || 0) + 1); });
    var o = {};
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k) || k.charAt(0) === '_' || typeof v[k] === 'function') continue;
      o[k] = copyShip(v[k], (depth || 0) + 1);
    }
    return o;
  }
  function signed(by, f) {
    var n = Math.abs(by).toFixed(f.dp);
    return (by > 0 ? '+' : '\u2212') + n + f.unit;
  }
  function figureDeltas(before, after) {
    var out = [];
    FIGURES.forEach(function (f) {
      var by = after[f.id] - before[f.id];
      /* A change too small to print is no change: "+0.0" is not a figure. */
      if (!(Math.abs(by) >= 0.5 * Math.pow(10, -f.dp))) return;
      out.push({ id: f.id, label: f.label, unit: f.unit, dp: f.dp, note: f.note || null,
                 before: before[f.id], after: after[f.id], by: by,
                 good: by * f.better > 0, text: signed(by, f) });
    });
    /* A figure with a twin (jump reach: the fuel aboard, and the tank
     * full) is one line when both change by the same printed amount, and
     * the plain label is then true either way. Where they differ, or only
     * one of them moves, each line says which it is, so a green and a red
     * "Jump reach" are never left to explain themselves (2027-01-01). */
    FIGURES.forEach(function (f) {
      if (!f.twin) return;
      var mine = null, hers = null;
      out.forEach(function (d) { if (d.id === f.id) mine = d; if (d.id === f.twin) hers = d; });
      if (mine && hers && mine.text === hers.text) { out.splice(out.indexOf(mine), 1); return; }
      [mine, hers].forEach(function (d) { if (d && d.note) d.label = d.label + ', ' + d.note; });
    });
    return out;
  }
  function fitPreview(G, act) {
    var before = shipFigures(G.ship);
    var g = Object.create(G), r = null;
    g.ship = copyShip(G.ship);
    g.ship.credits = 1e12;
    DRY_RUN++;
    try { r = act(g); }
    catch (err) { r = { ok: false, why: 'the yard cannot work that out (' + (err && err.message) + ')' }; }
    finally { DRY_RUN--; }
    /* The three shapes the yard's calls answer in: { ok, why }, a sum paid
     * (0 or less is a refusal), or nothing. */
    var ok = !!r && r !== 0 && r.ok !== false && !(typeof r === 'number' && r <= 0);
    if (!ok) return { ok: false, why: (r && r.why) || null, before: before, after: before, deltas: [], result: r };
    var after = shipFigures(g.ship);
    return { ok: true, why: null, before: before, after: after, deltas: figureDeltas(before, after), result: r };
  }
  /* A hull that cannot be traded for today (built to order, or refused):
   * nothing can be run, so only what is written on her papers and copied
   * to the ship unchanged by buyHull is set against yours - her hull
   * points and her bare hold. */
  function hullPapers(G, hullId) {
    var to = HULLS[hullId], s = G.ship;
    if (!to || !s) return [];
    var now = { hull: s.hullMax || 0, hold: s.cargoCap || 0 }, b = {}, a = {};
    FIGURES.forEach(function (f) { b[f.id] = a[f.id] = 0; });
    b.hull = now.hull; b.hold = now.hold; a.hull = to.hullMax || 0; a.hold = to.cargoCap || 0;
    return figureDeltas(b, a);
  }

  /* The original signature, preserved. Positive = bought at that price,
   * negative = you are short by that much, null = the purchase makes no
   * sense. Money is still tested before fit so "you cannot afford it" stays
   * the answer it always was. */
  function buyOutfit(G, kind, id) {
    var s = G.ship, item, ok = true;
    if (kind === 'gun') { item = GUNS[id]; ok = !!item && s.gun !== item.id; }
    else if (kind === 'turret') { item = TURRETS[id]; ok = !!item && s.turret !== id; }
    else if (kind === 'shield') { item = MODULES.shield; ok = !s.shield; }
    else if (kind === 'heatshield') { item = MODULES.heatshield; ok = !s.heatshield; }
    else if (kind === 'missile') {
      item = MISSILES[id];
      /* ONE TYPE PER RACK. Certified and bootleg rounds do not share a
       * feed, and more to the point a mixed rack would make the cook-off
       * unreadable — "is this crate the bad one" is the question the batch
       * hash exists to let the player answer, and it has no answer if the
       * rack is two crates at once. Refused with a reason, per the rule
       * canFit already follows. */
      /* ROOM IN THIS TYPE'S RACK, or a free rack to start one in. The old
       * rule was "one type per ship"; the rule now is one type per rack,
       * with the hull deciding how many racks there are. */
      var racksB = racksOf(s), existing = racksB[id];
      ok = !!item && (existing ? existing.n < item.rack
                               : rackList(s).length < rackSlots(s));
    }
    else if (kind === 'decoy') {
      var drack = decoyRackSize(s);
      item = DECOY; ok = drack > 0 && (s.decoys || 0) < drack;
    }
    else if (kind === 'sink') {
      /* Charges need the launcher, the way seekers would need a rack if
       * seekers had one yet. */
      var rack = sinkRackSize(s);
      item = SINK; ok = rack > 0 && s.sinks < rack;
    }
    if (!item || !ok) return null;
    /* The lien shuts the yard to CAPITAL fittings only. Missiles and heat
     * sinks are consumables a pilot in debt still needs to survive long
     * enough to pay it — see lienRefusal for why the line is drawn here.
     * The reason itself is surfaced by the caller, which has somewhere to
     * print it; this contract is numeric and older than the lien. */
    if (kind !== 'missile' && kind !== 'sink' && kind !== 'decoy' && lienOwed(G) > 0) return null;
    if (s.credits < item.price) return -item.price;

    if (kind === 'missile') {
      s.credits -= item.price;
      patronFor(G, item.price, 'ordnance');
      var racks2 = racksOf(s), r2 = racks2[item.id];
      /* A NEW CRATE GETS A NEW QUALITY, and the quality belongs to the
       * crate rather than to the round — buying the first of a batch is
       * what fixes it, and topping the same rack up does not re-roll it.
       * Hashed off the port and a per-career purchase counter, so the same
       * career buying at the same counter twice gets two different crates,
       * and reloading a save does not shop for a better one. */
      if (!r2) {
        var batch = null;
        if (item.grey) {
          s.missileSeq = (s.missileSeq || 0) + 1;
          var bh = RNG.hashString('batch|' + (G.ship.docked || '?') + '|' + s.missileSeq);
          batch = (bh % 1000) / 1000;
        }
        r2 = racks2[item.id] = { id: item.id, n: 0, batch: batch };
        /* A rack you just started is the one you meant to use, unless
         * something else is already armed and loaded. */
        if (!s.missiles) s.missileId = item.id;
      }
      r2.n++;
      syncRacks(s);
      return item.price;
    }
    if (kind === 'sink') { s.credits -= item.price; patronFor(G, item.price, 'ordnance'); s.sinks++; return item.price; }
    if (kind === 'decoy') { s.credits -= item.price; patronFor(G, item.price, 'ordnance'); s.decoys = (s.decoys || 0) + 1; return item.price; }

    /* A gun replaces whatever is in the first hardpoint, which is what the
     * old one-gun-at-a-time shop meant by "buying a gun". Anything else
     * takes the first free slot of its type. */
    var key = null;
    if (kind === 'gun') key = slotKeys(s).filter(function (k) {
      return slotType(k) === 'hardpoint';
    })[0] || null;

    var res = buyEquipment(G, item.id, key);
    if (!res.ok) return null;
    return res.cost;
  }

  /* Buying a hull. Trade-in at 70% of list, everything portable moves
   * across, and the deal is refused rather than allowed to strand cargo:
   * sell down to the new hold first. */
  /* `keep` buys the new hull WITHOUT trading the old one in: you pay the
   * sticker price and the ship you arrived in stays on the clamp as yours.
   * That is the only way a fleet ever comes into existence, and it is the
   * same transaction either way — the difference is one term in the price
   * and whether fleet.js gets a row. */
  /* `opts` (2026-10-19, shipyards): { fit, name, paint } — the order sheet.
   * A large hull bought at a SHIPYARD is built to order: `fit` maps her
   * slot keys to new fittings off this yard's shelf or to 'own:<key>' for
   * gear moved across from the ship you trade in (default: everything that
   * fits moves, as before). A large hull bought ANYWHERE ELSE is sold as
   * she sits — with the dock's own fit (stockFit) — and the gear on the
   * ship you trade in is taken at seven tenths, since there is nobody here
   * who can move it across. Small and medium hulls are unchanged. */
  function defaultOrderFit(s, to, keep) {
    if (keep) return {};
    var r = replanFit(s, to);
    if (!r.ok) return {};
    var out = {};
    for (var oldKey in r.moved) out[r.moved[oldKey]] = 'own:' + oldKey;
    return out;
  }

  /* The default outfit laid over the gear that is moving across: the
   * scoop and cruise drive's slots reserved first (and handed back empty,
   * for addHullStandard to fill and report), then the outfit into whatever
   * is left. */
  function outfitOver(hullId, movedFit) {
    var probe = { hullId: hullId, fit: {} };
    for (var mk in (movedFit || {})) probe.fit[mk] = movedFit[mk];
    var reserved = [];
    for (var hs = 0; hs < HULL_STANDARD.length; hs++) {
      if (hasFitted(probe, HULL_STANDARD[hs])) continue;
      var it = EQUIPMENT[HULL_STANDARD[hs]];
      var key = it && firstFreeSlot(probe, it.slot);
      if (key) { probe.fit[key] = it.id; reserved.push(key); }
    }
    var r = fitStock(probe);
    for (var rk = 0; rk < reserved.length; rk++) delete probe.fit[reserved[rk]];
    return { fit: probe.fit, cost: r.cost, added: r.added };
  }

  /* What the floor will charge for her, by buyHull's own arithmetic, for
   * the yard card to print before you press anything. Small and medium
   * hulls only — a large one is quoted through stockFit. */
  function floorQuote(G, hullId, keep) {
    var s = G.ship, to = HULLS[hullId], from = HULLS[s.hullId || 'talon'];
    if (!to) return { ok: false, cost: 0, outfit: [] };
    var base = keep ? to.price : to.price - Math.round(from.price * TRADE_IN);
    var moved = keep ? { ok: true, fit: {} } : replanFit(s, to);
    if (!moved.ok) return { ok: false, why: moved.why, cost: base, outfit: [] };
    var o = outfitOver(hullId, moved.fit);
    return { ok: true, cost: base + o.cost, outfit: o.added, outfitCost: o.cost };
  }

  /* A cockpit fit: 0, 1 or 2 (A, B, C). Anything else is the first. */
  var COCKPIT_LOOKS = 3;
  function cockpitChoice(v) {
    v = v | 0;
    return v >= 0 && v < COCKPIT_LOOKS ? v : 0;
  }
  /* What a yard charges to change it: a small job, a day's work for the
   * fitters - 2% of the hull, never under 150 cr. */
  function cockpitRefitCost(hullId) {
    var h = HULLS[hullId];
    return Math.max(150, Math.round((h ? h.price : 0) * 0.02));
  }
  /* Refit the cockpit at a shipyard. Same ship, same hull, same gear: the
   * glass's symbology and the frame round it change, and that is all. */
  function refitCockpit(G, look) {
    var s = G.ship, port = dockedPort(G);
    if (!port || !isShipyard(port)) return { ok: false, why: 'only a shipyard can refit a cockpit' };
    look = cockpitChoice(look);
    if ((s.cockpitLook | 0) === look) return { ok: false, why: 'that is the cockpit she has' };
    var cost = cockpitRefitCost(s.hullId);
    if (s.credits < cost) return { ok: false, why: 'need ' + cost + ' cr' };
    s.credits -= cost;
    patronFor(G, cost, 'refit');
    s.cockpitLook = look;
    s._cockpit = null;
    return { ok: true, cost: cost, look: look };
  }

  function buyHull(G, hullId, keep, opts) {
    var s = G.ship;
    var to = HULLS[hullId], from = HULLS[s.hullId || 'talon'];
    if (!to || to.id === s.hullId) return { ok: false, why: 'already flying one' };
    /* YOU CANNOT TRADE AWAY THE COLLATERAL. This is the refusal that makes
     * the lien a lien rather than a fine: without it, the answer to a debt
     * against the hull is to stop owning that hull. */
    var encH = lienRefusal(G);
    if (encH) return { ok: false, why: encH };
    if (s.modules && s.modules.length) return { ok: false, why: modulesAboardRefusal() };
    var port = dockedPort(G);
    /* BUILT TO ORDER MEANS BUILT (2026-10-19). Astra: "Build time for a
     * ship is realistic, and lets you anticipate the use of your new ship
     * even if you get blown up in your current one." A customised large
     * hull is commissioned (commission(), below) and handed over days
     * later; what buyHull sells is what is standing on a floor today. */
    if (to.orderOnly || to.military) {
      return { ok: false, why: 'the ' + to.name + ' is built to order — commission her at a shipyard' };
    }
    var gate = hullGate(G, port, to);
    if (!gate.present || gate.why) return { ok: false, why: gate.why };
    var plan = null;
    if (bigHull(to.id) && port) {
      if (!hullOnFloor(port, to.id, G.t)) {
        return { ok: false, why: isShipyard(port)
          ? 'none on the floor today — commission one and she is built for you'
          : 'she is not on the floor here' };
      }
      var sf = stockFit(G, port, to.id, G.t);
      var credit = keep ? 0 : Math.round(from.price * TRADE_IN) + gearValue(s, null);
      plan = { mode: 'stock', fit: sf.fit, moved: {}, cost: to.price + sf.gear - credit, items: sf.items };
    }
    var cost = plan ? plan.cost : (keep ? to.price : to.price - Math.round(from.price * TRADE_IN));
    if (cost > 0 && s.credits < cost) return { ok: false, why: 'need ' + cost + ' cr' };
    if (global.Sim.cargoMass(s) > to.cargoCap) {
      return { ok: false, why: 'hold too small for your cargo — sell some first' };
    }
    /* And the same refusal for the fit. Silently dropping a Class 3 laser
     * because you downsized is the worst possible outcome — worse than the
     * sale simply not happening, because the player does not find out until
     * the next fight. Same shape as the cargo refusal above: sell it down
     * yourself, deliberately, first. */
    /* KEEPING HER MEANS KEEPING HER GEAR. A trade-in moves the fit across
     * because the old hull is being taken away; a ship you are keeping is
     * still a ship, and stripping it on the way out would be the yard
     * quietly helping itself. So the new hull gets the standard kit and
     * nothing else, and the old one keeps what was bolted to it. */
    var moved = plan ? { ok: true, fit: plan.fit, moved: plan.moved }
              : keep ? { ok: true, fit: {}, moved: {} } : replanFit(s, to);
    if (!moved.ok) return { ok: false, why: moved.why };
    /* BUY = OUTFITTED (2026-10-20). A hull off the floor arrives with her
     * default outfit in whatever slots your own gear did not take, and the
     * outfit is in the price. The scoop and cruise drive keep the slots
     * they always get (they are reserved here, then left for
     * addHullStandard below so it can still report them). The large-hull
     * floor (`plan`) already carries the outfit, from stockFit. */
    var outfit = null;
    if (!plan) {
      outfit = outfitOver(to.id, moved.fit);
      cost += outfit.cost;
      if (cost > 0 && s.credits < cost) return { ok: false, why: 'need ' + cost + ' cr' };
      moved = { ok: true, fit: outfit.fit, moved: moved.moved };
    }
    var parked = null;
    if (keep) {
      /* A ship you are keeping has to be SOMEWHERE, and the only place a
       * ship can be left is a clamp you are standing on. `G.here` is the
       * star, not the port — the port is what the ship is docked to. */
      if (!global.Fleet) return { ok: false, why: 'no harbour master here' };
      var berth = s.docked && G.sys && G.sys.byId ? G.sys.byId[s.docked] : null;
      if (!berth) return { ok: false, why: 'you have to be docked to leave a ship' };
      parked = global.Fleet.park(G, s, berth.id, s.shipName);
      parked.portName = berth.name;
      parked.star = G.here ? G.here.id : null;
      parked.starName = G.here ? G.here.name : null;
    }
    s.credits -= cost;             // negative cost = they pay you the difference
    /* A trade-in that pays YOU out is no business brought to the yard,
     * which is why patronage only counts a positive bill. */
    patronFor(G, cost, 'hull');
    /* THE HULL'S BIRTH MARK. Stamped when the ship is bought and never
     * touched again — it is what the cockpit's flair is seeded from, so the
     * bridge you learned stays the bridge you have. Deliberately NOT the
     * registration: that is a field the player types on the yard page, and
     * hanging the shape of the room on it would rebuild your cockpit around
     * you every time you renamed the ship.
     *
     * Derived rather than random, so it is the same for the same career
     * doing the same thing: which hull, bought where, at what hour. */
    s.bornId = to.id + '@' + (G.here ? G.here.id : 'void') + '#' +
               Math.round((G.t || 0) / 3600);
    /* A NEW HULL FLIES ITS OWN COLOURS. A disguise is paint and a spoofed
     * transponder on a particular hull (captains.js) — it does not move
     * across with the gear. The new hull is a face no captain has seen,
     * which is the design's other route to a clean start ("buy a new
     * ship"), but under your own honest name it still carries your record. */
    s.disguise = null;
    s.hullId = to.id;
    s.wingsFolded = false; s.wingTravel = 0;      // off the floor with her wings open
    s.wingStow = true;                            // and stowing them when parked, until her pilot says otherwise
    /* THE COCKPIT YOU CHOSE (2026-11-21). Each hull comes with three
     * cockpit fits (Render.HULL_LOOKS: the HUD's colour and layout, the
     * window frame's reveal and posts), picked on the yard card when you
     * buy her; a shipyard can refit it later (refitCockpit). */
    s.cockpitLook = cockpitChoice(opts && opts.look);
    s.conv = null;                 // a new frame has no hardpoints cut into her hold
    s.meshKind = null;             // a new hull wears its own outside
    s.dryMass = to.dryMass;
    s.thrustKN = to.thrustKN;
    s.thrusterCap = to.thrusterCap;
    s.thrusterFuel = Math.min(s.thrusterFuel, to.thrusterCap);
    s.fuelCap = to.fuelCap;
    s.fuel = Math.min(s.fuel, to.fuelCap);
    s.cargoCap = to.cargoCap;
    s.hullMax = to.hullMax;
    s.hullHp = to.hullMax;         // a new hull arrives whole
    s.scars = []; s.scarSeq = 0;   // and unmarked; the old one's scars went with her (Fleet.record)
    s.sys = {}; s.repairJob = null;    // and so do her systems (systems.js)
    s.faults = []; s.faultSeq = 0;     // and the faults that were in them (faults.js)
    s.fit = moved.fit;             // the gear came across, replanned
    remapGroups(s, moved.moved);   // and so did which trigger it answers to
    /* AND THE HULL'S OWN STANDARD GEAR. A scoop is fitted to every hull
     * that leaves a yard, so one arrives with the ship even if the pilot
     * sold the last one — see HULL_STANDARD. Done after replanFit so it
     * fills a gap rather than competing for a slot with something the
     * player actually chose, and reported back so the yard can say it
     * happened instead of leaving it to be discovered mid-robbery. */
    /* The new hull arrives empty when the old one is being kept — her
     * cargo went with her, and so did her papers. */
    if (keep) {
      s.cargo = {};
      s.reg = null;
      s.shipName = null;
      /* AND HER PEOPLE. The crew went into the fleet record with the hull
       * they signed on to — see Fleet.record — so leaving them on the new
       * ship as well would clone every hand aboard and pay them twice. */
      s.crew = [];
      /* AND WHOEVER WAS RIDING. The hold went with the hull and so did the
       * berths, so every contract you were carrying is now HERS — the
       * freight is in her record's cargo and the passengers in her berths.
       * Marked so, or the bond would count tonnes against a hold that no
       * longer has them and the desk would nag you for freight that is on
       * the next clamp. Unload at the yard if you meant to keep it. */
      s.passengers = 0;
      if (parked) {
        var ml = G.missions || [];
        for (var mi = 0; mi < ml.length; mi++) if (ml[mi] && !ml[mi].carrier) ml[mi].carrier = parked.id;
      }
    }
    /* THE ORDER SHEET'S LAST TWO LINES: her name and her paint. A hull
     * from any other counter leaves in yard grey. */
    if (opts && opts.name) s.shipName = String(opts.name).slice(0, 24);
    s.paint = (opts && opts.paint && (opts.paint.p || opts.paint.t)) ? { p: opts.paint.p || null, t: opts.paint.t || null } : null;
    /* Off the floor she is nobody's: a faction livery is commissioned or
     * repainted at a yard (liveryRefusal). */
    s.livery = null; s.liveryFaction = null;
    var fitted = addHullStandard(s);
    syncLegacy(s);
    global.Sim.refreshShip(s);
    return { ok: true, cost: cost, standard: fitted, parked: parked, mode: plan ? plan.mode : 'floor',
             outfit: outfit ? outfit.added : (plan && plan.items) || [] };
  }

  /* ---- commissioning: a hull built for you (2026-10-19) -------------------
   * Astra: "Build time for a ship is realistic, and lets you anticipate the
   * use of your new ship even if you get blown up in your current one."
   *
   * You sign the order sheet at a shipyard and pay for her there and then.
   * You keep flying the ship you came in, so there is no trade-in at the
   * desk and nothing of yours moves across: she is built with what is on
   * this yard's shelf. Days later she is handed over AT THAT YARD as one
   * of your fleet (Fleet), with a week on the clamp paid for, and from
   * there you take command of her (takeCommand) — keeping the ship you
   * are in, or trading her in on the spot.
   *
   * The order is yours, not the hull's. Credits, standing and the paper
   * in your pocket survive a death (stripForRespawn), and so does this:
   * a pilot who is blown up in the old ship wakes in a Talon with a
   * better one already on the slip.
   *
   * Build time, in days, by size: a few days for a large hull, over a week
   * for an extra-large one, a fortnight for a capital ship. */
  /* S and M added 2026-10-20, when every hull got a build price: a day for
   * a small hull, two for a medium. A fleet carrier is a month: she is a
   * station. */
  var BUILD_DAYS = { S: 1, M: 2, L: 3, XL: 8 };
  var BUILD_DAYS_CAPITAL = 14;
  var BUILD_DAYS_CARRIER = 30;
  var DAY = 86400;
  /* What the yard covers on the clamp once she is handed over: a week, so
   * a pilot three stars away is not billed for a ship they have never
   * seen. Berthing starts after it, in Fleet.settle's weekly arithmetic. */
  var HANDOVER_GRACE = 7 * DAY;

  function buildDays(hullId) {
    var h = HULLS[hullId];
    if (!h) return 0;
    if (h.mobileStation) return BUILD_DAYS_CARRIER;                          // a fleet carrier
    if (h.military && sizeOf(hullId) === 'XL') return BUILD_DAYS_CAPITAL;   // a capital warship
    return BUILD_DAYS[sizeOf(hullId)] || 0;
  }

  function orders(G) { return (G && G.orders) || []; }

  /* Strip the 'own:' lines — a ship you keep flying keeps her gear. */
  function commissionFit(fit) {
    var out = {};
    for (var k in (fit || {})) if (fit[k] && String(fit[k]).indexOf('own:') !== 0) out[k] = fit[k];
    return out;
  }

  function quoteCommission(G, hullId, sheet) {
    var port = dockedPort(G);
    if (!port || !isShipyard(port)) return { ok: false, why: 'only a shipyard builds to order' };
    var q = quoteOrder(G, port, hullId,
                       { fit: commissionFit(sheet && sheet.fit), keep: true, commission: true });
    q.days = buildDays(hullId);
    q.port = port;
    /* A livery the yard will not paint is a build it will not take. */
    var liv = sheet && sheet.livery;
    if (q.ok && liv && liv !== 'civ') {
      var lw = LIVERY_HULLS[hullId] ? liveryRefusal(G, port, liv) : 'only a Crawler wears a faction\'s livery';
      if (lw) { q.ok = false; q.why = lw; }
    }
    return q;
  }

  function commission(G, hullId, sheet) {
    var q = quoteCommission(G, hullId, sheet);
    if (!q.ok) return { ok: false, why: q.why };
    var port = q.port, s = G.ship, t = G.t || 0;
    s.credits -= q.cost;
    patronFor(G, q.cost, 'build');
    var o = {
      id: 'yo' + Math.round(t) + '-' + hullId + '-' + orders(G).length,
      hullId: hullId,
      fit: q.fit,
      name: (sheet && sheet.name) ? String(sheet.name).slice(0, 24) : null,
      paint: (sheet && sheet.paint && (sheet.paint.p || sheet.paint.t))
        ? { p: sheet.paint.p || null, t: sheet.paint.t || null } : null,
      livery: (sheet && (sheet.livery === 'navy' || sheet.livery === 'syn')) ? sheet.livery : null,
      look: cockpitChoice(sheet && sheet.look),
      liveryFaction: sheet && sheet.livery === 'navy' ? port.faction
                   : (sheet && sheet.livery === 'syn' ? 'outlaw' : null),
      port: port.id, portName: port.name || null,
      star: G.here ? G.here.id : null, starName: G.here ? G.here.name : null,
      placed: t, due: t + q.days * DAY, paid: q.cost
    };
    if (!G.orders) G.orders = [];
    G.orders.push(o);
    return { ok: true, order: o, cost: q.cost, days: q.days };
  }

  /* Seconds until she is handed over; 0 once she is due. */
  function orderEta(o, t) { return o ? Math.max(0, o.due - (t || 0)) : 0; }

  /* Hand over every order that is due, as a fleet record at its yard.
   * Returns the lines to say. Runs once a frame from main.js and returns
   * before allocating anything when there is nothing on the slips. */
  function deliverOrders(G, t) {
    var list = G && G.orders;
    if (!list || !list.length) return [];
    var out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var o = list[i];
      if (!(t >= o.due)) continue;
      list.splice(i, 1);
      var h = HULLS[o.hullId];
      if (!h || !global.Fleet) continue;
      var ship = {
        hullId: o.hullId, fit: {}, cargo: {}, crew: [], passengers: 0,
        fuel: h.fuelCap, thrusterFuel: h.thrusterCap, hullHp: h.hullMax,
        /* Her papers: a new hull leaves the yard registered, from the seed
         * and the order, so the same order always reads the same code. */
        shipName: o.name || null, paint: o.paint || null,
        livery: o.livery || null, liveryFaction: o.liveryFaction || null,
        cockpitLook: cockpitChoice(o.look),
        reg: global.Sim && global.Sim.regCode ? global.Sim.regCode((G.seed || '') + '|yard|' + o.id) : null,
        bornId: o.hullId + '@' + (o.star || 'void') + '#' + Math.round(o.due / 3600)
      };
      for (var k in o.fit) ship.fit[k] = o.fit[k];
      addHullStandard(ship);
      var rec = global.Fleet.record(ship, o.port, o.name || h.name);
      rec.id = 'fs-' + o.id;                 // stable: the order's id, not the clock's
      rec.portName = o.portName; rec.star = o.star; rec.starName = o.starName;
      rec.berthTo = rec.wagesTo = o.due + HANDOVER_GRACE;
      global.Fleet.add(G, rec);
      out.push('The ' + (o.name || h.name) + ' is out of the slip at ' +
               (o.portName || 'the yard') + (o.starName ? ', ' + o.starName : '') +
               ' — she is yours, and her first week on the clamp is paid. FLEET.');
    }
    return out;
  }

  /* ---- taking command of a ship you own ----------------------------------
   * You step across the clamp into one of your own ships. `mode` 'keep'
   * leaves the one you were in on this clamp as part of your fleet;
   * 'tradein' sells her to the yard at the usual seven tenths, gear and
   * all, and brings your hold and your people across with you. A
   * partner's ship is hers, and a ship under way is not on this clamp. */
  function commandRefusal(G, rec, mode) {
    var s = G && G.ship;
    if (!rec) return 'no such ship';
    if (rec.partner) return 'the ' + rec.name + ' is ' + rec.partner.name + '\'s ship — she flies with you, not for you';
    if (rec.order) return 'the ' + rec.name + ' is under way';
    /* On a trading firm's book (tradingfirm.js): her hold is the firm's
     * money, and stepping into her would walk off with it. */
    if (rec.trade) return 'the ' + rec.name + ' is trading for a firm — stand her down at their office first';
    /* Trading on your own account (fleettrade.js, 2026-12-28): refused the
     * same way, and before the berth tests, so an idle trading ship on
     * this very clamp says this and not "walk to her hatch". Her hold was
     * bought with the stake and her books would be left open. */
    if (rec.merchant) return 'the ' + rec.name + ' is trading on your account — stand her down first';
    /* OFF A BERTH (2026-12-23, wing.js): flying with you, or in orbit. Her
     * record still names her last port, and it may be this one, but there
     * is no hatch on this clamp to step through. Each says how she gets
     * to one. */
    var Flt = global.Fleet;
    if (Flt && Flt.offBerth && Flt.offBerth(rec)) {
      if (rec.follow && rec.follow.live) return 'the ' + rec.name + ' is on your wing — dock, and she berths with you';
      return 'the ' + rec.name + ' is ' + (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name +
             ' — order her to a port first';
    }
    if (!s || !s.docked || rec.port !== s.docked ||
        (rec.star && G.here && rec.star !== G.here.id)) {
      return 'the ' + rec.name + ' is at ' + (rec.portName || 'another port') +
             (rec.starName ? ', ' + rec.starName : '') + ' — go to her';
    }
    var lien = lienRefusal(G);
    if (lien) return lien;
    if (s.modules && s.modules.length) return modulesAboardRefusal();
    if ((rec.arrears || 0) > (s.credits || 0)) {
      return 'the clamp is owed ' + rec.arrears + ' cr on her — settle it first';
    }
    if (mode === 'tradein') {
      var h = HULLS[rec.hullId];
      var carried = global.Sim ? global.Sim.cargoMass(s) : 0;
      var hers = 0;
      for (var k in (rec.cargo || {})) hers += rec.cargo[k] || 0;
      if (h && carried + hers > h.cargoCap + 1e-9) return 'her hold will not take yours as well — sell some first';
    }
    return null;
  }

  /* A Crawler's truss is not a hold that moves across with the cargo, and
   * a parked record has nowhere to keep a station module. So the modules
   * come off at a yard before anybody leaves her (construction.js). */
  function modulesAboardRefusal() {
    return 'station crates are still in her truss — lift them off at a shipyard first';
  }

  function tradeInValue(s) {
    var from = HULLS[(s && s.hullId) || 'talon'];
    return Math.round((from ? from.price : 0) * TRADE_IN) + gearValue(s, null);
  }

  function takeCommand(G, recId, mode) {
    var F = global.Fleet;
    if (!F) return { ok: false, why: 'no harbour master here' };
    mode = mode === 'tradein' ? 'tradein' : 'keep';
    var rec = F.byId(G, recId);
    var why = commandRefusal(G, rec, mode);
    if (why) return { ok: false, why: why };
    var s = G.ship, h = HULLS[rec.hullId];
    var port = dockedPort(G);
    if (rec.arrears > 0) {
      s.credits -= rec.arrears;
      patronFor(G, rec.arrears, 'berth');
      rec.arrears = 0;
    }
    var ml = G.missions || [], mi;
    var parked = null, credit = 0;
    if (mode === 'keep') {
      parked = F.park(G, s, s.docked, s.shipName);
      parked.portName = port ? port.name : rec.portName;
      parked.star = G.here ? G.here.id : null;
      parked.starName = G.here ? G.here.name : null;
      /* Whatever was riding in the old hold stays in her, and so do the
       * contracts that go with it. */
      for (mi = 0; mi < ml.length; mi++) if (ml[mi] && !ml[mi].carrier) ml[mi].carrier = parked.id;
    } else {
      credit = tradeInValue(s);
      s.credits += credit;
    }
    /* What was aboard HER comes to you. */
    for (mi = 0; mi < ml.length; mi++) if (ml[mi] && ml[mi].carrier === rec.id) delete ml[mi].carrier;
    var cargo = mode === 'keep' ? {} : (s.cargo || {});
    for (var c in (rec.cargo || {})) cargo[c] = (cargo[c] || 0) + rec.cargo[c];
    var crew = (mode === 'keep' ? [] : (s.crew || [])).concat(rec.crew || []);
    var riders = (mode === 'keep' ? 0 : (s.passengers || 0)) + (rec.passengers || 0);
    F.remove(G, rec.id);
    assumeHull(s, rec, cargo, crew, riders);
    return { ok: true, mode: mode, parked: parked, credit: credit, name: rec.name, hull: h };
  }

  /* `s` BECOMES HER: hull, fit, systems, scars, name and paint from the
   * record; hold, people and riders as the caller worked them out. Split
   * out of takeCommand (2026-12-23) so that the pod that boards a ship on
   * your wing (boardFromPod) makes you her captain by the same lines a
   * step across the clamp does. */
  function assumeHull(s, rec, cargo, crew, riders) {
    var h = HULLS[rec.hullId];
    s.disguise = null;
    s.hullId = rec.hullId;
    /* Fleet looked up here: this was takeCommand's body until 2026-12-23,
     * and master's stowed-wings line (2026-12-25) was written against its F. */
    var F = global.Fleet || {};
    s.wingsFolded = F.wingsStowed ? F.wingsStowed(rec) : !!rec.wingsFolded; s.wingTravel = s.wingsFolded ? 1 : 0;   // as she was parked (fleet.js wingsStowed)
    s.wingStow = rec.wingStow !== false;           // and her pilot's choice on stowing them
    s.bornId = rec.bornId || null;
    s.dryMass = h.dryMass;
    s.thrustKN = h.thrustKN;
    s.thrusterCap = h.thrusterCap;
    s.thrusterFuel = Math.min(rec.thrusterFuel != null ? rec.thrusterFuel : h.thrusterCap, h.thrusterCap);
    s.fuelCap = h.fuelCap;
    s.fuel = Math.min(rec.fuel != null ? rec.fuel : h.fuelCap, h.fuelCap);
    s.cargoCap = h.cargoCap;
    s.hullMax = h.hullMax;
    s.hullHp = Math.min(rec.hullHp != null ? rec.hullHp : h.hullMax, h.hullMax);
    /* Her scars are hers (scars.js): parked scorched, still scorched. */
    if (global.Scars) global.Scars.unpack(s, rec.scars);
    /* Her conversions before her fit: the fit is keyed to them. */
    s.conv = rec.conv ? JSON.parse(JSON.stringify(rec.conv)) : null;
    /* Her systems are hers (systems.js): a ship parked with a cracked
     * reactor is still cracked when you step aboard. Missing is whole.
     * Pips go back to balanced - a new seat, a new board. */
    s.sys = rec.sys ? JSON.parse(JSON.stringify(rec.sys)) : {};
    s.repairJob = null; s.air = 1; s.pips = null; s.paxHypoxia = 0;
    /* And where that damage is (faults.js, 2026-12-30): hers, not the
     * ship's you stepped out of. A record from before then has none, and
     * the next frame finds each damaged system one. */
    if (global.Faults) global.Faults.unpack(s, rec.faults); else { s.faults = []; s.faultSeq = 0; }
    s.fit = {};
    for (var fk in (rec.fit || {})) s.fit[fk] = rec.fit[fk];
    ensureSlipCore(s);             // parked before the slipspace bay existed: her size's drive
    s.milFuel = rec.milFuel || 0;
    s.groups = {};
    s.cargo = cargo;
    s.crew = crew;
    s.passengers = riders;
    s.shipName = rec.name || null;
    s.reg = rec.reg || null;
    s.paint = rec.paint || null;
    s.livery = rec.livery || null;
    s.liveryFaction = rec.liveryFaction || null;
    s.cockpitLook = cockpitChoice(rec.cockpitLook);
    s.cargoCost = rec.cargoCost || null;
    s.craftBay = rec.craftBay || null;
    syncLegacy(s);
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
  }

  /* THE POD BOARDS HER (Astra, 2026-12-23: "and then defend me or let me
   * board", then "Pod boards her"). You lost your ship with one of your
   * own on your wing: the pod goes to her and you have her, instead of
   * the free Talon above your home world. `s` is the fresh ship object
   * the respawn made, credits already carried over (main.js spawnShip).
   * What was in the lost hull is lost as it always was; what is in HER is
   * hers: hold, people, riders, the contracts she carries. `ashore` is
   * your hands set down at an outpost, who were not in the lost hull;
   * main.js hands them over because `s` is a new object and no longer
   * has them. No dock rules apply (lien, arrears, clamp): this is a
   * rescue, not a purchase or a berth. */
  function boardFromPod(G, rec, ashore, hooks) {
    var F = global.Fleet, s = G.ship, ml, mi;
    /* The passages that were in the lost hull fail BEFORE hers become
     * yours, or theirs would be settled out of her people (missions.js
     * lostWithHull). */
    if (global.Missions && global.Missions.lostWithHull) global.Missions.lostWithHull(G, hooks);
    ml = G.missions || [];
    for (mi = 0; mi < ml.length; mi++) if (ml[mi] && ml[mi].carrier === rec.id) delete ml[mi].carrier;
    var cargo = {};
    for (var c in (rec.cargo || {})) cargo[c] = rec.cargo[c];
    /* A ship trading on your own account (fleettrade.js, 2026-12-28) needs
     * no line here: Fleet.remove ends her order first and pays back what
     * she holds, so the stake is in your purse before she is yours to fly. */
    if (F) F.remove(G, rec.id);
    assumeHull(s, rec, cargo, (ashore || []).concat(rec.crew || []), rec.passengers || 0);
    /* Her people are paid from HER clock, not from the moment of the
     * rescue: the respawn set wagesTo to now, which forgave them what
     * they were owed since she was last settled. Rent she owed a harbour
     * (rec.arrears) IS let go: there is no clamp here to settle it at,
     * and nothing in a ship under way to carry it. */
    if (rec.wagesTo != null) s.wagesTo = rec.wagesTo;
    return { name: rec.name, hull: HULLS[rec.hullId] };
  }

  /* ---- death ------------------------------------------------------------ */
  /* The hull is gone; the pilot is not. Cargo and fitted upgrades were part
   * of the hull. Credits, standing and warrants are part of you. */
  function stripForRespawn(ship) {
    ship.cargo = {};
    ship.cargoCost = null;          // the hold is gone, and what it cost with it
    ship.paint = null;              // the new Talon is yard grey
    ship.livery = null;             // and nobody's colours
    ship.liveryFaction = null;
    ship.craftBay = null;           // and has no craft bay
    /* AND THE PEOPLE. The hull is gone and they were in it. Leaving the
     * roster standing would have you paying a gunner who went down with
     * the ship, which is the payroll finding the bug for you — and a crew
     * that survives every crash is a crew that never mattered.
     * NOT THE ONES WHO WERE NOT IN IT (2026-12-13): a hand set down at an
     * outpost is on this ship's books and a star system away from her. */
    ship.crew = (ship.crew || []).filter(function (p) { return p && p.out === 'outpost'; });
    /* (2026-12-23: that filter had been reading an EMPTY roster since it
     * was written. main.js makes a new ship object before it calls this,
     * so the hand at the outpost was lost with the rest. spawnShip now
     * carries those hands onto the new object, and this line keeps them.) */
    ship.shieldHp = 0;
    ship.heatShed = 0;
    ship.missiles = 0;
    ship.sinks = 0;
    /* Hull FIRST: slot keys are derived from it, so the kit has to be filed
     * against the hull it is going into. */
    ship.hullId = 'talon';
    ship.wingsFolded = false; ship.wingTravel = 0;
    var h = HULLS.talon;
    ship.dryMass = h.dryMass; ship.thrustKN = h.thrustKN;
    ship.thrusterCap = h.thrusterCap; ship.fuelCap = h.fuelCap;
    ship.cargoCap = h.cargoCap;
    ship.hullMax = h.hullMax; ship.hullHp = h.hullMax;
    ship.scars = []; ship.scarSeq = 0;                    // and her plating unmarked (scars.js)
    ship.sys = {}; ship.repairJob = null; ship.air = 1;   // a new hull's systems (systems.js)
    ship.faults = []; ship.faultSeq = 0;                  // and no faults in them (faults.js)
    /* And then the same kit a ship leaves the yard with — hand-written here
     * until it fell out of step with the yard and took piracy with it. See
     * STARTING_FIT. syncLegacy writes gun/turret/shield/heatshield from the
     * result, so the four legacy fields no longer need setting by hand and
     * cannot be set WRONG by hand either. */
    applyStartingFit(ship);
    global.Sim.refreshShip(ship);
  }

  var Combat = {
    /* What every hull leaves a yard with; start.js files it first on a
     * preset start for the same reason buyHull does. */
    HULL_STANDARD: HULL_STANDARD,
    TURRET_SLEW: TURRET_SLEW, AIM_CONE: AIM_CONE,
    npcHeat: npcHeat, addNpcHeat: addNpcHeat, NPC_SHED: NPC_SHED,
    pirateRack: pirateRack, updateNpcHeat: updateNpcHeat,
    jettisonRack: jettisonRack, hangChanceFor: hangChanceFor,
    batchFactor: batchFactor,
    wasteCustoms: wasteCustoms, expelledHere: expelledHere,
    WASTE_FINE: WASTE_FINE,
    seatsOf: seatsOf, passengersAboard: passengersAboard, seatsFree: seatsFree,
    hushQuote: hushQuote, hushWitness: hushWitness,
    HUSH_FROM_STANDING: HUSH_FROM_STANDING,
    HUSH_MIN_CORRUPTION: HUSH_MIN_CORRUPTION,
    INTIMIDATE_STANDING: INTIMIDATE_STANDING,
    RISK_TONNES: RISK_TONNES,
    localTradeRate: localTradeRate,
    effectiveCorruption: effectiveCorruption, systemCorruption: systemCorruption,
    effectiveCrime: effectiveCrime, effectiveDev: effectiveDev,
    bumpCorruption: bumpCorruption, decayedShift: decayedShift,
    bribeCost: bribeCost, bribePort: bribePort,
    corruptionLabel: corruptionLabel, violenceLabel: violenceLabel,
    CORRUPTION_BUMP_HUSH: CORRUPTION_BUMP_HUSH,
    CORRUPTION_BUMP_CUSTOMS: CORRUPTION_BUMP_CUSTOMS,
    CORRUPTION_BRIBE_AMOUNT: CORRUPTION_BRIBE_AMOUNT,
    CORRUPTION_SHIFT_CAP: CORRUPTION_SHIFT_CAP,
    CORRUPTION_HALFLIFE: CORRUPTION_HALFLIFE,
    GUNS: GUNS, TURRETS: TURRETS, MODULES: MODULES, MISSILES: MISSILES,
    missileSoldAt: missileSoldAt, GUIDE_WORDS: GUIDE_WORDS, SARH_CONE: SARH_CONE, sarhLit: sarhLit,
    HULLS: HULLS,
    EQUIPMENT: EQUIPMENT, LEGACY_GUN: LEGACY_GUN,
    SLOT_ORDER: SLOT_ORDER, SLOT_LABEL: SLOT_LABEL, RESALE: RESALE,
    LASER_DELIVERY: LASER_DELIVERY, PARTICLE: PARTICLE,
    shotFx: shotFx, npcShotVariety: npcShotVariety, npcShotLook: npcShotLook, SHOT_FX_S: SHOT_FX_S, BEAM_FX_S: BEAM_FX_S,
    damageAtRange: damageAtRange,
    slotKeys: slotKeys, slotType: slotType, firstFreeSlot: firstFreeSlot,
    /* HOLD INTO A HARDPOINT (2026-11-20). */
    convList: convList, convHold: convHold, convHoldTotal: convHoldTotal, convPrice: convPrice,
    convKey: convKey, convRefusal: convRefusal, convert: convert,
    unconvertRefusal: unconvertRefusal, unconvert: unconvert, isHiddenKey: isHiddenKey,
    visiblyArmed: visiblyArmed, exposeHidden: exposeHidden,
    CONV_HOLD: CONV_HOLD, CONV_PRICE: CONV_PRICE, CONV_MAX: CONV_MAX,
    CONV_HIDDEN_HOLD: CONV_HIDDEN_HOLD, CONV_HIDDEN_PRICE: CONV_HIDDEN_PRICE,
    CONV_HIDDEN_CORRUPT: CONV_HIDDEN_CORRUPT, CONV_REMOVE: CONV_REMOVE,
    fittedList: fittedList, fitSummary: fitSummary, canFit: canFit,
    fitItem: fitItem, unfitItem: unfitItem, sellFitted: sellFitted,
    syncLegacy: syncLegacy, migrateFit: migrateFit, replanFit: replanFit,
    buyEquipment: buyEquipment, stockAt: stockAt,
    fitPreview: fitPreview, shipFigures: shipFigures, hullPapers: hullPapers, FIGURES: FIGURES,
    CRUISE_DRIVES: CRUISE_DRIVES, CRUISE_BASE_C: CRUISE_BASE_C, CRUISE_REF_MASS: CRUISE_REF_MASS,
    cruiseDrives: cruiseDrives, cruiseMultiplier: cruiseMultiplier, cruiseTopC: cruiseTopC,
    cruiseOnMilfuel: cruiseOnMilfuel, drivePreview: drivePreview, driveSlotCount: driveSlotCount,
    STOCK_CORE: STOCK_CORE, stockCore: stockCore, stockCoreClass: stockCoreClass,
    ensureSlipCore: ensureSlipCore, budgetMass: budgetMass, budgetPower: budgetPower,
    ensureCruiseDrive: ensureCruiseDrive,
    SINK: SINK, sinkRackSize: sinkRackSize, armSink: armSink,
    scanLevel: scanLevel, scanShip: scanShip, hasScoop: hasScoop, hasSkimmer: hasSkimmer, surveyLevel: surveyLevel, magLevel: magLevel, sounderLevel: sounderLevel,
    npcArmament: npcArmament, hasTradeAnalyser: hasTradeAnalyser, hasPortAnalyser: hasPortAnalyser, playerDps: playerDps,
    weaponDps: weaponDps, ARMS_OUTGUN: ARMS_OUTGUN, ARMS_EDGE: ARMS_EDGE, armsBand: armsBand,
    hailRumour: hailRumour, rumourFacts: rumourFacts, RUMOUR_DAY: RUMOUR_DAY,
    startRescue: startRescue, updateRescue: updateRescue, restoreRescue: restoreRescue,
    endRescue: endRescue, stranded: stranded, launchPortBoat: launchPortBoat,
    RESCUE_CALLOUT: RESCUE_CALLOUT, RESCUE_PER_HOUR: RESCUE_PER_HOUR,
    RESCUE_PER_TONNE: RESCUE_PER_TONNE, SYNDICATE_MULT: SYNDICATE_MULT,
    SYNDICATE_HOLD_CUT: SYNDICATE_HOLD_CUT,
    RESCUE_WASTE_STANDING: RESCUE_WASTE_STANDING,
    rescueRate: rescueRate, holdBase: holdBase,
    towOptions: towOptions, requestTow: requestTow, cancelTow: cancelTow,
    towTime: towTime, TOW_LAWLESS_SURCHARGE: TOW_LAWLESS_SURCHARGE,
    TOW_MIN_WARP: TOW_MIN_WARP,
    LIEN_CUT: LIEN_CUT, lienOwed: lienOwed, addLien: addLien, lienTake: lienTake,
    payLien: payLien, lienRefusal: lienRefusal,
    RESCUE_SCRAMBLE: RESCUE_SCRAMBLE, RESCUE_HOLD: RESCUE_HOLD,
    RESCUE_CLOSE: RESCUE_CLOSE,
    addHeat: addHeat, updateSink: updateSink,
    WITNESS_RANGE: WITNESS_RANGE, DISTRESS_DELAY: DISTRESS_DELAY,
    TRADER_GUN: TRADER_GUN, NPC_GUN: NPC_GUN, npcClass: npcClass, SYNDICATE_GUN: SYNDICATE_GUN, NPC_HULL: NPC_HULL,
    POLICE_GUN: POLICE_GUN, POLICE_MISSILE: POLICE_MISSILE, firePoliceMissile: firePoliceMissile,
    DECOY: DECOY, FLARE: FLARE, ECM: ECM, PD: PD, decoyRackSize: decoyRackSize, hasEcm: hasEcm,
    launchDecoy: launchDecoy, dropFlare: dropFlare, toggleEcm: toggleEcm,
    SILENT: SILENT, hasShroud: hasShroud, toggleSilent: toggleSilent, breakCover: breakCover, report: report, citeJamming: citeJamming, JAM_CITATION: JAM_CITATION,
    updateCountermeasures: updateCountermeasures, spawnDecoy: spawnDecoy, updateTurret: updateTurret,
    updateMissiles: updateMissiles,
    SYNDICATE_TRUST: SYNDICATE_TRUST,
    updateNpcFire: updateNpcFire, damageNpcBy: damageNpcBy, holdOf: holdOf,
    UNARMED_CLASSES: UNARMED_CLASSES,
    DISTRESS_DELAY_ARMED: DISTRESS_DELAY_ARMED,
    DISTRESS_DELAY_CIVIL: DISTRESS_DELAY_CIVIL,
    surveyQuiet: surveyQuiet, gravLevel: gravLevel,
    isSurveyItem: isSurveyItem, surveyFitted: surveyFitted, surveyOn: surveyOn, surveyRunning: surveyRunning,
    SURVEY_BOOST: SURVEY_BOOST, isMapItem: isMapItem, boostLevel: boostLevel, surveyBoost: surveyBoost,
    setSurveyBoost: setSurveyBoost, cycleSurveyBoost: cycleSurveyBoost,
    surveyState: surveyState, setSurvey: setSurvey, toggleSurvey: toggleSurvey, spinSurvey: spinSurvey,
    SURVEY_SPIN_S: SURVEY_SPIN_S, SURVEY_WARP: SURVEY_WARP,
    isArmedNpc: isArmedNpc, distressDelayFor: distressDelayFor,
    /* Distress: the call as a signal rather than an accounting delay. */
    DISTRESS_LIFE: DISTRESS_LIFE, DISTRESS_MAX: DISTRESS_MAX,
    HELP_TENDER: HELP_TENDER, HELP_SECURITY: HELP_SECURITY,
    RESCUE_STANDING: RESCUE_STANDING,
    distressList: distressList, broadcastDistress: broadcastDistress,
    mayday: mayday, maydayReason: maydayReason, maydayWord: maydayWord,
    offenceWord: offenceWord, answerDistress: answerDistress,
    dispatchResponder: dispatchResponder, eligibleResponder: eligibleResponder,
    releaseResponder: releaseResponder, updateDistress: updateDistress,
    WANTED_HUNT: WANTED_HUNT, BOUNTY: BOUNTY, ATTACK_STANDOFF: ATTACK_STANDOFF,
    SMUGGLING_FINE_PER_TONNE: SMUGGLING_FINE_PER_TONNE, SEARCH_FLOOR: SEARCH_FLOOR,
    CONTRABAND_SEVERITY: CONTRABAND_SEVERITY, STANDING_HIT: STANDING_HIT,
    MILFUEL_LICENCE_STANDING: MILFUEL_LICENCE_STANDING,
    contrabandSeverity: contrabandSeverity, fineFor: fineFor,
    DUMPING_FINE_PER_TONNE: DUMPING_FINE_PER_TONNE, REPORT_FLOOR: REPORT_FLOOR,
    resolveScan: resolveScan,
    /* slice 4: the crooked law */
    answerShakedown: answerShakedown, tickShakedown: tickShakedown, shakedownFee: shakedownFee,
    applySuspensions: applySuspensions, SUSPENDED_S: SUSPENDED_S,
    shakedownWanted: shakedownWanted, lawWitness: lawWitness, inspectorOf: inspectorOf,
    WITNESS_KM: WITNESS_KM, SHAKEDOWN_MIN_CORRUPTION: SHAKEDOWN_MIN_CORRUPTION, SHAKEDOWN_S: SHAKEDOWN_S,
    TROUBLE_S: TROUBLE_S,
    dumping: dumping,
    isCleared: isCleared,
    requestClearance: requestClearance,
    clearanceRefusal: clearanceRefusal, withdrawClearances: withdrawClearances, padRefusal: padRefusal,
    autoClearance: autoClearance,
    hasTransponder: hasTransponder,
    hailShip: hailShip, hailTrade: hailTrade, hailAssist: hailAssist,
    rackList: rackList, rackSlots: rackSlots, armRack: armRack,
    nextRack: nextRack, syncRacks: syncRacks, mountsOf: mountsOf, fireMount: fireMount,
    HAIL_RANGE_KM: HAIL_RANGE_KM,
    queueJumpsOf: queueJumpsOf,
    FREE_JUMPS: FREE_JUMPS,
    arriveAtPort: arriveAtPort,
    clearAllClearances: clearAllClearances,
    requestLaunch: requestLaunch,
    launchCleared: launchCleared,
    spendLaunch: spendLaunch,
    grantClearance: grantClearance,
    doorsOpen: doorsOpen,
    hackControl: hackControl, breachedHere: breachedHere,
    clearBreaches: clearBreaches, breakerRating: breakerRating,
    HACK_COOLDOWN: HACK_COOLDOWN, HACK_SKILL: HACK_SKILL,
    BREACH_FINE: BREACH_FINE,
    isFugitive: isFugitive,
    payFugitive: payFugitive,
    fleeSystem: fleeSystem,
    UNCLEARED_FINE: UNCLEARED_FINE,
    initShip: initShip, npcHull: npcHull,
    update: update,
    isMarked: isMarked, markOf: markOf, markPirate: markPirate, creditPirateKill: creditPirateKill,
    plantables: plantables, plantInTug: plantInTug, towDelivered: towDelivered,
    MARK_KILLS: MARK_KILLS, MARK_FLOOR: MARK_FLOOR, MARK_RELEASE: MARK_RELEASE,
    fireGun: fireGun, fireGroup: fireGroup, fireMissile: fireMissile,
    /* For the gunnery test (2026-10-25): seekers can lose a lock now. */
    updateMissiles: updateMissiles, SEEKER_TRACK: SEEKER_TRACK, SEEKER_COMMIT: SEEKER_COMMIT,
    groupOf: groupOf, setGroup: setGroup, toggleGroup: toggleGroup,
    gunsInGroup: gunsInGroup,
    muzzleOf: muzzleOf, muzzleWorld: muzzleWorld, hullLen: hullLen, cannonGlow: cannonGlow,
    manifestFor: manifestFor, holdOf: holdOf, purseOf: purseOf,
    npcShield: npcShield, splitDamage: splitDamage, hullSize: hullSize,
    NPC_DRIVER: NPC_DRIVER, carriesDriver: carriesDriver,
    NPC_SHIELD: NPC_SHIELD, MAX_IMPACTS: MAX_IMPACTS,
    /* Shots on a station (scars.js): main.js sets api.portHitTest. */
    api: api, portOnRay: portOnRay, stationStruck: stationStruck, STATION_HULL: STATION_HULL, markImpact: markImpact,
    damageNpc: damageNpc, damagePlayer: damagePlayer, killNpc: killNpc,
    blastAt: blastAt, reportSabotage: reportSabotage, torpedoSoldAt: torpedoSoldAt,
    launchTorpedo: launchTorpedo,
    torpedoesAboard: torpedoesAboard, torpedoSearch: torpedoSearch, inboundToPort: inboundToPort,
    TORP_FINE: TORP_FINE,
    liftTrader: liftTrader,
    reapLifted: reapLifted,
    LOOT_BOUNTY_SHARE: LOOT_BOUNTY_SHARE, HUSH_LOOT_SHARE: HUSH_LOOT_SHARE, lootBounty: lootBounty,
    crime: crime, witnessNear: witnessNear,
    bountyTotal: bountyTotal, wantedHere: wantedHere, fleetPort: fleetPort,
    sellsHulls: sellsHulls,
    landsLarge: landsLarge, hullOnFloor: hullOnFloor, hullsAt: hullsAt,
    /* shipyards, 2026-10-19 */
    HULL_SIZES: HULL_SIZES, sizeOf: sizeOf, bigHull: bigHull, isShipyard: isShipyard,
    takesXL: takesXL, yardRefusal: yardRefusal, orderRefusal: orderRefusal,
    orderList: orderList, stockFit: stockFit, quoteOrder: quoteOrder,
    HULL_STOCK: HULL_STOCK, fitStock: fitStock, standardProbe: standardProbe, buyPrice: buyPrice,
    hullGate: hullGate, BUILD_DAYS_CARRIER: BUILD_DAYS_CARRIER,
    outfitOver: outfitOver, floorQuote: floorQuote, addHullStandard: addHullStandard,
    commission: commission, quoteCommission: quoteCommission, buildDays: buildDays,
    orders: orders, orderEta: orderEta, deliverOrders: deliverOrders,
    takeCommand: takeCommand, boardFromPod: boardFromPod, commandRefusal: commandRefusal, tradeInValue: tradeInValue,
    BUILD_DAYS: BUILD_DAYS, BUILD_DAYS_CAPITAL: BUILD_DAYS_CAPITAL, HANDOVER_GRACE: HANDOVER_GRACE,
    defaultOrderFit: defaultOrderFit, PAINTS: PAINTS, PAINT_BY_ID: PAINT_BY_ID,
    liveryRefusal: liveryRefusal, repaintLivery: repaintLivery, LIVERY_HULLS: LIVERY_HULLS,
    LIVERY_NAMES: LIVERY_NAMES, LIVERY_STANDING: LIVERY_STANDING, REPAINT_PRICE: REPAINT_PRICE,
    TRADE_IN: TRADE_IN,
    hullChance: hullChance, HULL_WINDOW: HULL_WINDOW,
    transponderKind: transponderKind, forgedPasses: forgedPasses,
    transponderPasses: transponderPasses, FORGED_PASS: FORGED_PASS,
    capitalShadow: capitalShadow, CAPITAL_WATCH: CAPITAL_WATCH,
    contrabandAboardFor: contrabandAboardFor,
    dockRefused: dockRefused, dockRefusal: dockRefusal, payBounty: payBounty,
    settleCost: settleCost, workOff: workOff, workOffOwed: workOffOwed, garnish: garnish,
    demandFrom: demandFrom, syndicateStanding: syndicateStanding,
    /* Boarding part 3 (2026-10-31): her drive, her nerve. */
    demandSurrender: demandSurrender, surrenderOdds: surrenderOdds, surrenderBase: surrenderBase, disableNpc: disableNpc,
    standoff: standoff, standoffOdds: standoffOdds, standoffPrice: standoffPrice, REPEL_S: REPEL_S,
    STRIKE_GRACE_S: STRIKE_GRACE_S, theName: theName, TheName: TheName, shootsAtYou: shootsAtYou, pushCargo: pushCargo, tickPushes: tickPushes, PUSH_S: PUSH_S,
    driveHit: driveHit, roll01: roll01, DRIVE_FAIL: DRIVE_FAIL, SURRENDER_RANGE_KM: SURRENDER_RANGE_KM,
    repairCost: repairCost, repair: repair, deadPanelCount: deadPanelCount, refinishCost: refinishCost,
    buyOutfit: buyOutfit, buyHull: buyHull,
    refitCockpit: refitCockpit, cockpitRefitCost: cockpitRefitCost, cockpitChoice: cockpitChoice,
    stripForRespawn: stripForRespawn
  };

  global.Combat = Combat;
  if (typeof module !== 'undefined' && module.exports) module.exports = Combat;
})(typeof window !== 'undefined' ? window : globalThis);
