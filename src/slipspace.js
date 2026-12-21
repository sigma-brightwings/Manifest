/* slipspace.js — the corridor between stars, and everyone else who is in it.
 *
 * Until now a jump was a cutscene: seven seconds of tunnel, a clock that ran
 * forward, and a new sky at the end. Nobody else was ever in there. This file
 * makes the corridor a PLACE — with traffic, with wakes at both mouths, and
 * with the possibility of being caught in it.
 *
 * Three ideas, in dependency order:
 *
 *  1. TRANSIT TIME IS MASS. The old flat 7 h/ly is replaced by a base plus a
 *     mass term. The number is chosen so that a FULLY LADEN player ship still
 *     takes almost exactly seven hours per light year — the game everyone has
 *     been playing is the heavy end of the new curve, not a different curve.
 *     Flying light is now genuinely faster, which is the whole premise: you
 *     cannot catch anybody in a full hold.
 *
 *  2. LANES ARE A TIMETABLE, NOT A FLEET. Interstellar traffic is generated
 *     the same way system traffic always was — a periodic schedule that is a
 *     pure function of (seed, t). Nothing is stored, nothing is ticked while
 *     you are elsewhere, and a wake you find is COMPUTED from the timetable
 *     rather than remembered. A ship only becomes an object with state at the
 *     moment you are actually in the corridor with it.
 *
 *  3. A WAKE IS EVIDENCE. Slipspace entry and exit both tear the local
 *     vacuum and leave exotic matter behind — red and arcing where a hull
 *     departed, blue where one arrived. It disperses over hours. Scanning it
 *     tells you where they went and roughly what they were, and how much it
 *     tells you depends on how fresh it is and how close you got. That is the
 *     whole intelligence loop: find the wake, read the wake, follow the ship.
 *
 * Two pieces of fitted hardware answer each other across this file. The WAKE
 * BAFFLE scatters what you leave behind, so you are hard to find at all. The
 * HARMONIC TRANSIT ANCHOR resists the pull once somebody has found you. They
 * are priced accordingly: the baffle is cheap because it only helps before
 * anything has gone wrong, and the anchor is dear because it is the one that
 * helps afterwards.
 */
(function (global) {
  'use strict';

  var RNG = global.RNG || require('./rng.js');

  /* ---- hull classes ------------------------------------------------------
   * One axis, all-up tonnage, four bands. Everything sized to a hull — the
   * two modules, how hard you pull, how hard you resist — is sized off this
   * rather than off a separate stat, because a second stat would drift away
   * from the first one the moment somebody added a hull and forgot.
   *
   * The player's reference hull is 146 t fully laden, comfortably Class I.
   * The boundaries are set wide enough that a heavier player hull later can
   * be added without silently re-pricing everybody's fitted equipment. */
  /* `pull` deliberately spans far less than `resist` does. An early version
   * ran pull from 1.0 to 4.6 and it made the anchor worthless: a bulk hull
   * tore a light one out in six seconds whatever it had fitted, so the most
   * expensive module in the game bought a player nothing they could feel.
   * Mass should help an interdictor, but the defence has to be able to
   * answer it, and a defence that only works against your own weight class
   * is not a defence. */
  var HULL_CLASSES = [
    { idx: 0, id: 'I',   name: 'light',  maxTonnes: 200,      pull: 1.00, resist: 2.20 },
    { idx: 1, id: 'II',  name: 'medium', maxTonnes: 600,      pull: 1.45, resist: 3.00 },
    { idx: 2, id: 'III', name: 'heavy',  maxTonnes: 1800,     pull: 1.95, resist: 4.00 },
    { idx: 3, id: 'IV',  name: 'bulk',   maxTonnes: Infinity, pull: 2.50, resist: 5.50 }
  ];

  function hullClassFor(tonnes) {
    for (var i = 0; i < HULL_CLASSES.length; i++) {
      if (tonnes <= HULL_CLASSES[i].maxTonnes) return HULL_CLASSES[i];
    }
    return HULL_CLASSES[HULL_CLASSES.length - 1];
  }

  /* A representative tonnage for a hull class, for when a scan resolved the
   * class but not the mass. Used to answer "could I catch her" off a partial
   * read — which is the whole reason fidelity matters to the chase decision
   * rather than only to the flavour text: a good scan lets you work out
   * whether the pursuit is on before you spend the fuel, a poor one leaves
   * you guessing, and no scan at all leaves you unable to say. */
  var CLASS_TYPICAL = { I: 150, II: 400, III: 1200, IV: 2600 };

  function classTypicalTonnes(id) { return CLASS_TYPICAL[id] || 0; }

  function hullClassById(id) {
    for (var i = 0; i < HULL_CLASSES.length; i++) {
      if (HULL_CLASSES[i].id === id) return HULL_CLASSES[i];
    }
    return null;
  }

  /* All-up mass of the player's ship, in tonnes. Deliberately the same sum
   * Galaxy.jumpFuel uses — if these two ever disagree, a jump could cost
   * fuel for a mass it does not take time for, which is nonsense. */
  function allUpMass(ship) {
    if (!ship) return 0;
    var cargo = 0;
    if (ship.cargo) for (var k in ship.cargo) cargo += ship.cargo[k];
    return (ship.dryMass || 0) + (ship.fuel || 0) + (ship.milFuel || 0) + (ship.thrusterFuel || 0) + cargo;
  }

  /* ---- transit time ------------------------------------------------------
   * hours/ly = BASE + (all-up tonnes / 100) * PER_100T
   *
   * Calibration, and it is not an accident: the player's hull fully laden is
   * 42 dry + 28 jump fuel + 12 reaction mass + 64 cargo = 146 t, which lands
   * on 4.2 + 1.46*1.9 = 6.97 h/ly. The old constant was 7. So every jump the
   * game has ever made is still, to within a rounding error, the jump it
   * always was — and everything below a full hold is new speed the player
   * just acquired by unloading.
   *
   * Empty (82 t) comes out at 5.76 h/ly, about 21% faster than laden. A
   * Class III freighter at ~900 t takes 21.3 h/ly, three times slower. That
   * ratio is what makes interception possible at all: you can watch a
   * freighter leave, spend an hour deciding, jump after it, and still be in
   * the corridor with it. */
  var BASE_HOURS_PER_LY = 4.2;
  var HOURS_PER_LY_PER_100T = 1.9;
  var MAX_HOURS_PER_LY = 40;        // even a bulk hauler arrives eventually

  function hoursPerLy(tonnes) {
    var h = BASE_HOURS_PER_LY + (Math.max(0, tonnes) / 100) * HOURS_PER_LY_PER_100T;
    return Math.min(MAX_HOURS_PER_LY, h);
  }

  function transitSeconds(lightYears, tonnes) {
    return Math.max(0, lightYears) * hoursPerLy(tonnes) * 3600;
  }

  /* ---- the military drive ------------------------------------------------
   * The Chernobyl, as everyone calls it. Navy standard issue, fittable by
   * anyone who can find one and pay for it.
   *
   * It halves the corridor. That is the entire pitch, and it is an enormous
   * one — half the time means half the market drift, half the head start
   * you give a freighter you are chasing, half the window for the shortage
   * you are flying toward to be relieved by somebody closer.
   *
   * What it costs is not credits. A Chernobyl will not ingest clean
   * hydrogen; it eats reprocessed fissile slugs, which exist in about one
   * system in six (see Economy.licenseMilitaryFuel) and which take up hold
   * space you were going to sell out of. And it breeds RADIOACTIVE WASTE,
   * into the same hold, on the way. So the price of arriving in half the
   * time is arriving with a hold that has evidence in it — and the
   * Syndicate does not ban the drive, it bans the waste, which means the
   * ban is a decision rather than a wall: come in cold and nobody has
   * anything to charge you with.
   *
   * ARMED, not merely fitted. A drive you cannot turn off would make every
   * jump into pirate space a fine, so the fitting is permanent and the
   * BURN is per-jump. Fit it once; decide every time. */
  var MIL_FACTOR = 0.5;             // halves hours per light year

  /* CALIBRATED AGAINST HYDROGEN, because a drive that is faster AND cheaper
   * is not a decision, it is an upgrade you take without thinking.
   *
   * The reference hull with an empty hold is 82 t all-up. Ten light years
   * on hydrogen is 0.016 * 82 * 10 = 13.1 t at 55 cr/t — about 720 cr. The
   * same jump on slugs is 0.0020 * 82 * 10 = 1.64 t at roughly 1,170 cr/t
   * where a licensed plant sells it — about 1,900 cr. So halving the
   * corridor costs a bit under three times the propellant bill, plus a
   * tonne of waste in the hold you now have to answer for, plus the hold
   * space both of them occupy on a run you were carrying cargo on.
   *
   * That is the shape it should have: a Chernobyl is what you run when
   * arriving early is worth more than the cargo you gave up to do it. */
  var MIL_FUEL_PER_LY_PER_TONNE = 0.0020;   // slugs, from the hold
  var MIL_WASTE_PER_SLUG = 0.62;    // tonnes of waste per tonne burned

  function militaryClass(ship) { return fittedClass(ship, 'mildrive'); }

  /* Fitted AND switched on. `milArmed` defaults to true the first time a
   * drive is fitted — nobody buys one to leave it cold — but it is a plain
   * boolean on the ship, so it saves, and an older career without the
   * field simply has no drive to arm. */
  function milRunning(ship) {
    return !!(ship && militaryClass(ship) && ship.milArmed !== false);
  }

  /* Hours per light year for a SPECIFIC ship, which is the only version a
   * caller with a ship in hand should use. `hoursPerLy(tonnes)` stays
   * exactly what it was — the corridor's own physics, with no hardware in
   * it — because that is what the traffic model and the tests quote. */
  function hoursPerLyFor(tonnes, ship) {
    var h = hoursPerLy(tonnes);
    if (milRunning(ship)) return h * MIL_FACTOR;
    return civilRunning(ship) ? h * CIVIL_FACTOR : h;
  }

  /* ---- the civil slipspace drive (2026-11-09) ---------------------------
   * Astra modelled a civilian slipspace drive in four classes beside the
   * military one: "the increased drive class should actually increase the
   * possible range jumped". Then, the same day: "you need a slipspace
   * drive or milfuel drive to travel from one star system to another; a
   * class I drive is standard with the spaceframe of the S size ships, and
   * class II comes with M size ships" (combat.js THE SLIPSPACE BAY: III
   * for L and IV for XL, by the same step).
   *
   * So the civil drive is THE drive - what every ship in this game has
   * always been jumping on, now with a name and a class - and the
   * calibration is pinned to it:
   *   - the corridor's hours a light year (hoursPerLy) ARE a civil
   *     drive's, so CIVIL_FACTOR is 1 and the military drive's half is
   *     still what makes the Chernobyl the fast one;
   *   - a Class I's REACH is the reach every jump in the game was tuned
   *     on (factor 1), so an S hull jumps exactly as far as it always did.
   *     Each class up takes a tonne of hydrogen 15% further. An M hull's
   *     standard Class II therefore reaches 15% further than it used to,
   *     an L's III 30% and an XL's IV 45%: the bigger frame carries the
   *     bigger drive, and burns more a light year to need it.
   * The class still has to cover the hull, as every slipspace module's
   * does (moduleEffective): a drive too small for her all-up mass still
   * opens the corridor, but at Class I's reach and no better, so nobody
   * is stranded by loading the hold. Every hull's standard drive covers
   * her fully laden.
   *
   * The military drive's class buys reach the same way, out of its own
   * tank of slugs: one rule for what a drive class means, whichever drive
   * it is. One drive core at a time (combat.js SLIP_FIT `group`). */
  var CIVIL_FACTOR = 1;
  var RANGE_BY_CLASS = { I: 1.00, II: 1.15, III: 1.30, IV: 1.45 };

  /* No drive, no jump. Every ship has one in her slipspace bay (combat.js
   * ensureSlipCore), so this is the guard for a ship built some other
   * way. A ship with no fit map at all - the corridor's own reference
   * hulls in the tests, NPC traffic on the timetable - is not asked. */
  function hasDriveCore(ship) {
    if (!ship) return false;
    if (!global.Combat || !global.Combat.fittedList || !ship.fit) return true;
    return !!(fittedClass(ship, 'slipdrive') || fittedClass(ship, 'mildrive'));
  }

  function civilClass(ship) { return fittedClass(ship, 'slipdrive'); }
  function civilRunning(ship) {
    return !!(ship && civilClass(ship) && moduleEffective(ship, 'slipdrive'));
  }

  /* How much further a tonne of propellant carries this ship than a Class
   * I's, for the drive doing the work: the military drive while it is
   * armed, the civil drive otherwise. 1 when neither is fitted, or the one
   * fitted is too small a class for the hull. */
  function rangeFactor(ship) {
    if (!ship) return 1;
    var kind = milRunning(ship) ? 'mildrive' : 'slipdrive';
    var cls = fittedClass(ship, kind);
    if (!cls || !moduleEffective(ship, kind)) return 1;
    return RANGE_BY_CLASS[cls] || 1;
  }

  /* Slugs burned and waste bred by one jump. Returns zeroes for a ship that
   * is not running hot, so callers need no branch of their own. */
  function militaryBurn(ship, lightYears) {
    if (!milRunning(ship)) return { fuel: 0, waste: 0 };
    var slugs = Math.max(0, lightYears) * MIL_FUEL_PER_LY_PER_TONNE * allUpMass(ship) / rangeFactor(ship);
    return { fuel: slugs, waste: slugs * MIL_WASTE_PER_SLUG };
  }

  /* ---- THE MILFUEL TANK (2026-11-09) ------------------------------------
   * Astra: "Drive fuel can be refilled from the cargo hold and the ship
   * status screen, and maximums that fill up a slipspace drive/milfuel drive
   * are dependent on the size of the ship."
   *
   * Hydrogen always had its tank (`fuelCap`, a hull figure). Milfuel was
   * burned straight out of the hold, a slug at a time, by the military
   * slipspace drive and the military cruise drives alike. It now has a tank
   * of its own, fitted with the first drive that burns it: `ship.milFuel`,
   * filled from milfuel in the hold on the SHIP screen (TO DRIVE, or Enter
   * on the row), the way hydrogen goes TO TANKS.
   *
   * SIZED TO THE SHIP: an eighth of her hydrogen tank, which is the ratio
   * of what the two drives burn a light year (MIL_FUEL_PER_LY_PER_TONNE
   * against Galaxy's 0.016). A full milfuel tank therefore reaches as far
   * as a full hydrogen one, on any hull: a Talon's holds 4.6 t, a Leviathan's
   * 35. What is in the hold is cargo until you put it in the tank. */
  var MILFUEL_TANK_SHARE = MIL_FUEL_PER_LY_PER_TONNE / 0.016;

  function burnsMilfuel(ship) {
    if (militaryClass(ship)) return true;
    var by = slipFits(ship);
    return !!(by && by._mil);
  }
  function milFuelCap(ship) {
    if (!ship || !burnsMilfuel(ship)) return 0;
    /* The hull's figure when the record has none yet (a ship mid-build). */
    var cap = ship.fuelCap;
    if (!cap && global.Combat && global.Combat.HULLS && global.Combat.HULLS[ship.hullId]) cap = global.Combat.HULLS[ship.hullId].fuelCap;
    return Math.round((cap || 0) * MILFUEL_TANK_SHARE * 10) / 10;
  }
  function milFuelOf(ship) { return (ship && ship.milFuel) || 0; }

  /* Milfuel from the hold into the tank, up to the tank's room, keeping
   * back `keep` tonnes (cargo under contract is not yours to burn).
   * Returns the tonnes moved. */
  function milFuelFromHold(ship, keep) {
    if (!ship || !ship.cargo) return 0;
    var have = ship.cargo.milfuel || 0;
    var free = Math.max(0, have - (keep || 0));
    var room = Math.max(0, milFuelCap(ship) - milFuelOf(ship));
    var t = Math.floor(Math.min(free, room) * 100 + 1e-6) / 100;   // 4.6*100 is 459.999...
    if (t <= 0) return 0;
    ship.cargo.milfuel = have - t;
    if (ship.cargo.milfuel <= 1e-9) delete ship.cargo.milfuel;
    ship.milFuel = milFuelOf(ship) + t;
    return t;
  }


  /* ---- fitted hardware ---------------------------------------------------
   * Both modules are sized to the hull they are fitted to, because the field
   * has to cover the hull: a Class I baffle on a bulk freighter would leave
   * most of the ship sticking out of it.
   *
   * Pricing, against a game where a courier contract pays 1,800-4,800 cr and
   * you start with 7,000 (3,200 when this was priced). The baffle is a few good runs. The anchor is a
   * campaign. That gap is deliberate and it is the whole economic shape of
   * the feature: hiding is affordable, and being unpullable is not.
   *
   * The anchor RESISTS, it does not refuse. Bought, fitted and powered, it
   * makes a light interdictor unable to hold you at all and a heavy one work
   * for it — but a big enough hull with enough patience still gets you. A
   * module that ended the mechanic outright would delete the feature for
   * anybody who could afford it, including deleting your own piracy against
   * everyone rich enough to have one. */
  var MODULES = {
    baffle: {
      id: 'baffle',
      name: 'Wake Baffle',
      blurb: 'Scatters the exotic matter you leave at both mouths of a jump, ' +
             'so what you leave behind is harder to find and harder to read.',
      price: { I: 6000, II: 11000, III: 19000, IV: 28000 },
      /* Multiplies the strength of the wake you leave. Lower is better
       * hidden; it never reaches zero, because a jump is a violent thing and
       * something always tears. */
      wakeFactor: { I: 0.30, II: 0.34, III: 0.40, IV: 0.46 }
    },
    /* Priced like the anchor and then some. This is a warship's drive on a
     * civilian hull: the money is the smallest of its costs, and it should
     * still be a campaign to get one. */
    mildrive: {
      id: 'mildrive',
      name: 'Military Slipspace Drive',
      blurb: 'Halves your transit. Will not take hydrogen — it burns ' +
             'reprocessed fissile slugs out of a tank of its own, filled ' +
             'from your hold, and breeds waste into the hold as it goes. ' +
             'Arriving hot where the Syndicate holds ground is a 10,000 cr ' +
             'fine and an escort to the edge of the system.',
      price: { I: 44000, II: 78000, III: 130000, IV: 195000 },
      factor: MIL_FACTOR
    },
    /* The civil drive (see CIVIL_FACTOR). About two-fifths the price of
     * the military drive of the same class: a long saving for a trader,
     * never a campaign. */
    slipdrive: {
      id: 'slipdrive',
      name: 'Slipspace Drive',
      blurb: 'What gets you out of the system. Every hull leaves the yard ' +
             'with one sized to her frame; each class up takes a tonne of ' +
             'hydrogen fifteen percent further. Legal everywhere; nothing ' +
             'in your hold to explain.',
      price: { I: 18000, II: 32000, III: 52000, IV: 78000 },
      factor: CIVIL_FACTOR
    },
    anchor: {
      id: 'anchor',
      name: 'Harmonic Transit Anchor',
      blurb: 'Holds your corridor against an interdiction harmonic. It will ' +
             'not refuse a determined heavy hull, but it will make one work.',
      price: { I: 28000, II: 55000, III: 95000, IV: 140000 },
      /* Multiplies the hull's own resistance. A hull always resists a little
       * on its own; the anchor is what turns that into a real defence. The
       * bigger units are marginally better in absolute terms because they
       * have more power to work with, but only marginally — the class is
       * about what the field COVERS, not how hard it pulls. */
      resistFactor: { I: 1.00, II: 1.06, III: 1.12, IV: 1.18 }
    }
  };

  function modulePrice(kind, classId) {
    var m = MODULES[kind];
    if (!m) return 0;
    return m.price[classId] || 0;
  }

  /* What is fitted, as a hull-class id, or null.
   *
   * IT USED TO BE `ship.modules = { baffle: 'I', anchor: null }` — a field
   * invented here because the corridor needed somewhere to look and nothing
   * else was reaching for it. That was the wrong home and it cost the
   * feature everything an outfitting system provides: there was no way to
   * BUY either module, no mass, no power draw, no save, and no refusal when
   * one would not go. `combat.js` had all of that already.
   *
   * So the modules are now `EQUIPMENT` entries in the internal slot — four
   * classes each, since the class is what the field covers — and this reads
   * the fit map. The design still lives up in MODULES above: price, wake
   * factor, resist factor. combat.js owns only what it takes to bolt one on.
   *
   * The old field is still read as a fallback, deliberately. It is what the
   * corridor tests set, and anything already carrying one keeps working —
   * the same courtesy the equipment table extends to legacy weapon ids, and
   * for the same reason: a migration that silently drops the player's
   * ninety-five-thousand-credit anchor is not a migration. */
  function fittedClass(ship, kind) {
    if (!ship) return null;
    var by = slipFits(ship);
    if (by && by[kind]) return by[kind];
    return (ship.modules && ship.modules[kind]) || null;
  }

  /* One pass over the fitted list, kept until the fit changes (2026-11-09).
   * The HUD asks for the jump range every frame, and the range now asks
   * which drive is running, what class it is and whether it covers the
   * hull - four walks of the fitted list a call, which cost the intercept
   * pip its frame budget. Keyed on the hull and every slot's contents, so
   * a refit, a trade-in or a new hull is seen at once. Not enumerable: it
   * never reaches a save or a fleet record. */
  function slipFits(ship) {
    var Combat = global.Combat;
    if (!Combat || !Combat.fittedList) return null;
    var sig = ship.hullId + '|', fit = ship.fit;
    if (fit) for (var k in fit) sig += k + '=' + fit[k] + ';';
    var c = ship._slipFits;
    if (c && c.sig === sig) return c.by;
    var by = {}, list = Combat.fittedList(ship);
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (!it) continue;
      if (it.slipKind && !by[it.slipKind]) by[it.slipKind] = it.slipClass;
      if (it.mil) by._mil = true;
    }
    Object.defineProperty(ship, '_slipFits', { value: { sig: sig, by: by }, writable: true, configurable: true, enumerable: false });
    return by;
  }

  /* A module only works if it is rated for the hull it is bolted to. Fitting
   * a light baffle to a heavy hull is legal and useless, and the shop says
   * so rather than refusing the sale — a player is allowed to buy the wrong
   * thing, they are just told first. */
  function moduleEffective(ship, kind) {
    var fitted = fittedClass(ship, kind);
    if (!fitted) return false;
    var need = hullClassFor(allUpMass(ship));
    var have = hullClassById(fitted);
    return !!have && have.idx >= need.idx;
  }

  /* ---- interdiction arithmetic -------------------------------------------
   * Lock is a number in [0,1] that grows while an attacker holds a target
   * inside lock range and decays when it does not. The target's resistance
   * BLEEDS it continuously, so an outmatched attacker does not merely lock
   * slowly — the lock never grows at all, and the readout says so honestly
   * rather than creeping toward a number it will never reach.
   *
   *   d(lock)/dt = (pull - resist * BLEED) / LOCK_SECONDS      in range
   *   d(lock)/dt = -1 / LOCK_RELEASE                           out of range
   *
   * The measured shape, with the player's 146 t hull as the target:
   *
   *   unanchored, light attacker      38 s      the ordinary bad day
   *   Class I anchor, light attacker  5+ min    a light pirate gives up
   *   Class I anchor, medium          48 s      still gets you, working
   *   Class I anchor, bulk            16 s      mass eventually tells
   *
   * That is the promise the price is charging for: fit an anchor and the
   * cheap opportunist can no longer touch you, while the serious hunter
   * still can. Turning BLEED down to 0.22 collapsed the middle two rows
   * into each other and made the module feel like a rounding error. */
  var LOCK_SECONDS = 25;
  var LOCK_RELEASE = 6;        // seconds to bleed a full lock once you lose them
  var ANCHOR_BLEED = 0.42;

  function pullOf(tonnes) { return hullClassFor(tonnes).pull; }

  /* Resistance of a target: its hull's own stubbornness, multiplied by an
   * anchor if it is carrying one that fits. An unanchored hull resists a
   * little — mass is mass — which is why hullClassFor carries `resist` and
   * the anchor only scales it. */
  function resistOf(tonnes, anchorClassId) {
    var base = hullClassFor(tonnes).resist;
    if (!anchorClassId) return base * 0.36;   // bare hull: stubborn, not defended
    var mod = MODULES.anchor.resistFactor[anchorClassId] || 1;
    var need = hullClassFor(tonnes);
    var have = hullClassById(anchorClassId);
    // An undersized anchor covers only part of the hull, and helps only partly.
    var fit = (have && have.idx >= need.idx) ? 1 : 0.45;
    return base * mod * fit;
  }

  /* Net lock rate per second, before range gating. Negative or zero means
   * this attacker cannot hold this target however long they stay alongside,
   * and the HUD should say "CANNOT HOLD" rather than draw a stalled bar. */
  function lockRate(attackerTonnes, targetTonnes, targetAnchorClass) {
    var pull = pullOf(attackerTonnes);
    var resist = resistOf(targetTonnes, targetAnchorClass);
    return (pull - resist * ANCHOR_BLEED) / LOCK_SECONDS;
  }

  function canHold(attackerTonnes, targetTonnes, targetAnchorClass) {
    return lockRate(attackerTonnes, targetTonnes, targetAnchorClass) > 1e-6;
  }

  /* Seconds of unbroken proximity to complete a lock from cold, or Infinity
   * if it cannot be done. Quoting this is far more useful to a pilot than
   * quoting a rate. */
  function lockTime(attackerTonnes, targetTonnes, targetAnchorClass) {
    var r = lockRate(attackerTonnes, targetTonnes, targetAnchorClass);
    return r > 1e-6 ? 1 / r : Infinity;
  }

  /* Reaction mass, in tonnes, to actually tear a hull out once the lock
   * completes. Scaled by THEIR mass, because you are dragging it. This is
   * what rations piracy: the player's whole reaction tank is 12 t, so a
   * 900 t freighter costs five of them and you had better be sure the hold
   * is worth it.
   *
   * It was 0.9 at first, which made the same freighter cost 8.1 t — and left
   * a successful pirate sitting in interstellar space with two tonnes of
   * reaction mass and a robbery still to conduct. The cost should ration the
   * decision, not strand you the moment you win. At 0.55 the ceiling lands
   * around 2,100 t, which is most of the lane traffic and none of the bulk
   * haulers: to rob a bulker you need a bigger ship, and that is the right
   * thing for it to mean. */
  var TEAR_MASS_PER_100T = 0.55;

  function tearCost(targetTonnes) {
    return (Math.max(0, targetTonnes) / 100) * TEAR_MASS_PER_100T;
  }

  /* ---- corridor speed ----------------------------------------------------
   * Inside the corridor you have a throttle, and it is the only control that
   * matters. It trades reaction mass for corridor speed.
   *
   * THE BAND IS DELIBERATELY ASYMMETRIC, and this is the single most
   * important number in the feature. Pushing the corridor wider than your
   * mass wants it is hard: +35% and no more. Letting it close down is easy:
   * all the way to a fifth of nominal.
   *
   * The reason is the whole shape of an interception. Catching a freighter
   * is the easy half — you are three or four times its speed and you close
   * on it whatever you do. The hard half is STAYING alongside: overhaul it
   * at full tilt and you are past and gone in a second and a half, with the
   * lock barely started. So you have to throttle back and MATCH, and a
   * symmetric band would not let a fast hull slow to a freighter's pace at
   * all — you would be physically unable to hold the thing you had just
   * caught. A 0.20 floor covers a speed ratio of five to one, which is every
   * hull you are able to tear out anyway.
   *
   * This is the same lesson the in-system pirates already teach, arrived at
   * from the other side: they close, they match velocity, and only then do
   * they make their demand. */
  var THROTTLE_UP = 0.35;                // fastest you can force it: 1.35x
  var THROTTLE_DOWN = 0.80;              // slowest you can let it close: 0.20x
  var THROTTLE_BAND = THROTTLE_UP;       // kept for callers that quote the ceiling
  var BOOST_MASS_PER_HOUR = 0.55;        // t of reaction mass at full throttle

  function throttleScale(throttle) {
    var t = Math.max(-1, Math.min(1, throttle || 0));
    return t >= 0 ? (1 + t * THROTTLE_UP) : (1 + t * THROTTLE_DOWN);
  }

  /* Fraction of the corridor covered per SIM second at a given throttle. */
  function corridorRate(lightYears, tonnes, throttle) {
    var nominal = transitSeconds(lightYears, tonnes);
    if (nominal <= 0) return 1;
    return (1 / nominal) * throttleScale(throttle);
  }

  /* Reaction mass burned per REAL second of corridor flight. Quadratic in
   * throttle and free at neutral, so an ordinary jump never touches the
   * tank — but loitering alongside a freighter is not free, because holding
   * a corridor at a width it does not want is work in either direction.
   * Boosting costs more than braking, which is the same asymmetry the speed
   * band has and for the same reason. */
  function corridorBurn(throttle) {
    var t = Math.max(-1, Math.min(1, throttle || 0));
    var k = t >= 0 ? 1 : 0.55;
    return (BOOST_MASS_PER_HOUR / 3600) * t * t * k;
  }

  /* ---- lanes -------------------------------------------------------------
   * Which stars does traffic actually run between? Not all of them: a lane
   * needs a reason. Every star gets lanes to a handful of its nearest
   * neighbours, weighted so that same-faction pairs trade more than pairs
   * across a border, because that is what a border is for.
   *
   * Lanes are SYMMETRIC and derived from the pair, not from the endpoint you
   * happen to be standing on — the id is built from the two star ids in
   * sorted order. That matters: a wake you read at one end has to describe
   * the same ship the other end is expecting, or following it would take you
   * somewhere nobody was going. */
  var LANE_NEIGHBOURS = 5;        // candidate nearest stars per star
  var LANE_MAX_LY = 14;           // nobody runs a scheduled service further

  function laneId(a, b) {
    return a.id < b.id ? (a.id + '~' + b.id) : (b.id + '~' + a.id);
  }

  function dist3(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /* Unit vector from one star toward another, in galaxy coordinates. The
   * system view reuses this directly as a direction in world space, which is
   * what makes departure wakes cluster on the outward bearing of wherever
   * they are going — you can read the traffic pattern of a system off its
   * sky before you scan a single wake. */
  function bearing(from, to) {
    var dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    return { x: dx / d, y: dy / d, z: dz / d };
  }

  /* The hulls that fly between stars. Bigger and slower than anything on the
   * in-system rails, because crossing four light years in a hull the size of
   * a shuttle is not a business. */
  var LANE_CLASSES = [
    { cls: 'packet',   w: 22, label: 'packet',        tonnes: [90, 210],    color: '#9fd4ff' },
    { cls: 'trader',   w: 30, label: 'trader',        tonnes: [260, 560],   color: '#d8c79a' },
    { cls: 'freighter', w: 28, label: 'freighter',    tonnes: [700, 1500],  color: '#c9b98a' },
    { cls: 'bulker',   w: 12, label: 'bulk hauler',   tonnes: [1900, 3600], color: '#a8d8c0' },
    { cls: 'liner',    w: 8,  label: 'liner',         tonnes: [420, 900],   color: '#e0c0ff' }
  ];

  function pickLaneClass(rng) {
    var total = 0, i;
    for (i = 0; i < LANE_CLASSES.length; i++) total += LANE_CLASSES[i].w;
    var r = rng.next() * total;
    for (i = 0; i < LANE_CLASSES.length; i++) {
      r -= LANE_CLASSES[i].w;
      if (r <= 0) return LANE_CLASSES[i];
    }
    return LANE_CLASSES[0];
  }

  var LANE_LINES = ['Ardent', 'Coldwater', 'Fenwick', 'Halcyon', 'Ironwake', 'Juno',
                    'Kestrel', 'Lodestar', 'Mirefast', 'Northlight', 'Overwater',
                    'Pilgrim', 'Quillon', 'Redsail', 'Slipstream', 'Tallow',
                    'Verity', 'Windlass'];
  var LANE_HULLS = ['Carrier', 'Runner', 'Drover', 'Packet', 'Barge', 'Clipper',
                    'Lighter', 'Tender', 'Wain', 'Ferryman', 'Longhaul'];

  /* Every lane that touches this star. Cached on the galaxy by star id,
   * because the answer never changes for a given galaxy — it is a pure
   * function of star positions, which are fixed at build time. */
  function lanesFrom(galaxy, star) {
    if (!galaxy || !star) return [];
    if (!galaxy._lanes) galaxy._lanes = {};
    if (galaxy._lanes[star.id]) return galaxy._lanes[star.id];

    /* Compared BY ID, not by object identity. A star handed in from a
     * rebuilt galaxy — after a load, or from a test that builds twice — is
     * an equal but different object, and an identity check silently let it
     * become its own nearest neighbour at zero distance. Nothing threw; the
     * lane list just quietly went wrong. Same lesson as nav locks storing
     * kind+id rather than a reference. */
    /* The stranger suns (galaxy.js appendExotics) run no scheduled service,
     * at either end. Partly because who would - a dead sun's worlds are a
     * prospector's trip, not a timetable's - and partly because a lane is
     * chosen among the five nearest stars, so letting them in would have
     * re-routed the traffic on lanes that already existed. */
    if (star.exotic) { galaxy._lanes[star.id] = []; return galaxy._lanes[star.id]; }
    var near = [];
    for (var i = 0; i < galaxy.stars.length; i++) {
      var s = galaxy.stars[i];
      if (s.id === star.id || s.exotic) continue;
      var d = dist3(star, s);
      if (d > LANE_MAX_LY) continue;
      near.push({ star: s, d: d });
    }
    near.sort(function (a, b) { return a.d - b.d; });
    near = near.slice(0, LANE_NEIGHBOURS);

    var out = [];
    for (var n = 0; n < near.length; n++) {
      out.push(buildLane(galaxy, star, near[n].star, near[n].d));
    }
    galaxy._lanes[star.id] = out;
    return out;
  }

  /* One lane, built from the PAIR so both ends agree on it. Its own named
   * substream keyed off the galaxy seed and the sorted pair id, so adding
   * lanes could never have shifted a single existing star, faction or
   * system — the same additive discipline as ports and underground bays. */
  function buildLane(galaxy, from, to, distance) {
    var id = laneId(from, to);
    var rng = new RNG('galaxy-lane|' + galaxy.seed + '|' + id);

    /* Same-faction pairs run a denser service than cross-border ones. */
    var sameFlag = from.factionId && from.factionId === to.factionId;
    var runs = rng.int(sameFlag ? 2 : 1, sameFlag ? 4 : 2);

    var legs = [];
    for (var r = 0; r < runs; r++) {
      var spec = pickLaneClass(rng);
      var tonnes = Math.round(rng.range(spec.tonnes[0], spec.tonnes[1]));
      var cross = transitSeconds(distance, tonnes);
      var layover = rng.range(0.6, 3.2) * 86400;
      /* A round trip: out, sit, back, sit. The period is what makes the
       * timetable answer any t at all without simulating anything. */
      var period = 2 * (cross + layover);
      legs.push({
        idx: r,
        name: rng.pick(LANE_LINES) + ' ' + rng.pick(LANE_HULLS),
        cls: spec.cls,
        className: spec.label,
        color: spec.color,
        tonnes: tonnes,
        hullClass: hullClassFor(tonnes).id,
        /* Whether this operator fits a baffle, and an anchor. Big money
         * protects itself: the heavier the hull the likelier both. A lane
         * ship's kit is fixed for the life of the galaxy, so the freighter
         * you failed to hold last week is the same one you will fail to
         * hold next week — which is information, and worth remembering. */
        baffle: rng.chance(0.10 + hullClassFor(tonnes).idx * 0.10)
                  ? hullClassFor(tonnes).id : null,
        anchor: rng.chance(0.06 + hullClassFor(tonnes).idx * 0.13)
                  ? hullClassFor(tonnes).id : null,
        cross: cross,
        layover: layover,
        period: period,
        t0: rng.range(0, period),
        /* Which end this run starts from, so a lane's ships are not all
         * pointing the same way at the same time. */
        originId: rng.chance(0.5) ? from.id : to.id
      });
    }

    return {
      id: id,
      a: from.id < to.id ? from : to,
      b: from.id < to.id ? to : from,
      distance: distance,
      sameFaction: !!sameFlag,
      legs: legs
    };
  }

  /* Where is one scheduled run, at time t, relative to a given star?
   *
   * Returns null when the ship is sitting in port rather than in transit or
   * freshly moved. Otherwise: which way it is going, how far through, and
   * the two moments that matter — when it left and when it lands. */
  function runState(lane, leg, t) {
    var origin = leg.originId === lane.a.id ? lane.a : lane.b;
    var other = origin === lane.a ? lane.b : lane.a;

    var phase = ((t - leg.t0) % leg.period + leg.period) % leg.period;
    var cycleStart = t - phase;

    // out: [0, cross)   sit: [cross, cross+layover)
    // back: [cross+layover, 2cross+layover)   sit: rest
    if (phase < leg.cross) {
      return {
        lane: lane, leg: leg, dir: 'out',
        from: origin, to: other,
        departedAt: cycleStart,
        arrivesAt: cycleStart + leg.cross,
        progress: phase / leg.cross,
        inTransit: true
      };
    }
    var backStart = leg.cross + leg.layover;
    if (phase >= backStart && phase < backStart + leg.cross) {
      return {
        lane: lane, leg: leg, dir: 'back',
        from: other, to: origin,
        departedAt: cycleStart + backStart,
        arrivesAt: cycleStart + backStart + leg.cross,
        progress: (phase - backStart) / leg.cross,
        inTransit: true
      };
    }
    /* Not flying. Report the leg that most recently LANDED, because that is
     * what leaves an arrival wake behind, and the one about to leave. */
    if (phase < backStart) {
      return {
        lane: lane, leg: leg, dir: 'out',
        from: origin, to: other,
        departedAt: cycleStart,
        arrivesAt: cycleStart + leg.cross,
        progress: 1, inTransit: false
      };
    }
    return {
      lane: lane, leg: leg, dir: 'back',
      from: other, to: origin,
      departedAt: cycleStart + backStart,
      arrivesAt: cycleStart + backStart + leg.cross,
      progress: 1, inTransit: false
    };
  }

  /* Every run on every lane touching this star, at time t. */
  function runsAt(galaxy, star, t) {
    var lanes = lanesFrom(galaxy, star);
    var out = [];
    for (var i = 0; i < lanes.length; i++) {
      for (var j = 0; j < lanes[i].legs.length; j++) {
        var st = runState(lanes[i], lanes[i].legs[j], t);
        if (st) out.push(st);
      }
    }
    return out;
  }

  /* ---- wakes -------------------------------------------------------------
   * A wake is not stored anywhere. It is what you get when you ask the
   * timetable "did anything leave or land here recently", and it exists for
   * as long as the exotic matter takes to disperse.
   *
   * Red and arcing where a hull went in. Blue where one came out. That is
   * the entire read at a glance, before you scan anything: red means
   * somebody left and there is a trail to follow, blue means somebody
   * arrived and is probably still in the system. */
  /* Sixteen hours to disperse completely, and the fade is quadratic, so the
   * useful part is the first two. Measured against the timetable this puts
   * roughly two or three wakes in a busy system at any given moment and
   * leaves one entirely empty about a tenth of the time — which is the right
   * shape. The scarcity that matters is not "is there a wake", it is "is
   * there a wake still fresh enough to be worth following", and a six-hour
   * life put the wrong one of those in the player's way. */
  var WAKE_LIFE = 16 * 3600;         // seconds until it is gone entirely
  var WAKE_SCAN_RANGE = 240000;      // km — you have to go and look
  var WAKE_HALF_LIFE = 6 * 3600;     // seconds — how a wake LOOKS as it goes

  /* 1 at birth, 0 at WAKE_LIFE, halving every WAKE_HALF_LIFE in between:
   * exponential decay with the tail shifted down so it reaches zero
   * exactly when the wake stops existing. With a 6 h half-life over 16 h
   * that is about 65% at 3 h, 28% at 8 h, 11% at 12 h. */
  function wakeDecay(age) {
    if (!(age > 0)) return 1;
    if (age >= WAKE_LIFE) return 0;
    var k = Math.LN2 / WAKE_HALF_LIFE;
    var floor = Math.exp(-k * WAKE_LIFE);
    return (Math.exp(-k * age) - floor) / (1 - floor);
  }

  function wakesAt(galaxy, star, t) {
    var runs = runsAt(galaxy, star, t);
    var out = [];
    for (var i = 0; i < runs.length; i++) {
      var st = runs[i];
      // A departure from HERE leaves a red wake here.
      if (st.from.id === star.id) {
        var dAge = t - st.departedAt;
        if (dAge >= 0 && dAge < WAKE_LIFE) out.push(makeWake('departure', st, star, dAge));
      }
      // An arrival AT here leaves a blue one.
      if (st.to.id === star.id && !st.inTransit) {
        var aAge = t - st.arrivesAt;
        if (aAge >= 0 && aAge < WAKE_LIFE) out.push(makeWake('arrival', st, star, aAge));
      }
    }
    out.sort(function (a, b) { return a.age - b.age; });
    return out;
  }

  function makeWake(kind, st, star, age) {
    var other = st.from.id === star.id ? st.to : st.from;
    var b = bearing(star, other);
    /* Strength falls off smoothly and is cut by a baffle. A baffled hull's
     * wake is faint from the moment it forms, so it both fades out of scan
     * range sooner and reads worse while it lasts — one number doing both
     * jobs, which is why the baffle is worth its price without needing a
     * second mechanic. */
    var linear = Math.max(0, 1 - (age / WAKE_LIFE));
    var fade = linear * linear;               // disperses fast at first
    var decay = wakeDecay(age);
    var full = wakeRadius(st.leg.tonnes);
    var baffled = st.leg.baffle
      ? (MODULES.baffle.wakeFactor[st.leg.baffle] || 0.4) : 1;
    return {
      id: kind.charAt(0) + ':' + st.lane.id + ':' + st.leg.idx + ':' +
          Math.round(kind === 'departure' ? st.departedAt : st.arrivesAt),
      kind: kind,
      lane: st.lane,
      leg: st.leg,
      atStar: star,
      otherStar: other,
      dir: b,
      age: age,
      life: WAKE_LIFE,
      /* The hole this hull tore, in km — a function of tonnage alone, so a
       * test can assert that a bulker's mark really is bigger than a
       * packet's regardless of when it is looked at. */
      radiusFull: full,
      /* What is left of it NOW. A wake does not only dim as it disperses, it
       * CLOSES: space is pulling itself back together, and a mark that faded
       * while staying the same size would read as a light being turned down
       * rather than a wound healing. */
      /* HALF-LIFE, like radioactive decay (2026-10-20). Astra: "it should
       * slowly fade and shrink over the time it does show in system;
       * almost like radioactive decay." Size and brightness both follow
       * wakeDecay(): half gone every WAKE_HALF_LIFE, renormalised so it
       * lands on exactly zero at WAKE_LIFE instead of popping out at
       * 6%. The hole closes to a quarter of its torn size. */
      radius: full * (0.25 + 0.75 * decay),
      strength: fade * baffled,
      /* What the EYE sees, kept apart from what the scanner reads.
       * `strength` (and so scan fidelity and every balance number built
       * on it) is untouched; only the drawing reads `glow`. */
      glow: decay * baffled,
      decay: decay,
      baffled: !!st.leg.baffle,
      departedAt: st.departedAt,
      arrivesAt: st.arrivesAt,
      run: st
    };
  }

  /* How big a hole does a given hull tear?
   *
   * Size scales with the mass that went through, so a wake reports the
   * tonnage of its ship BEFORE you have scanned anything — you can pick the
   * bulk hauler's wake out of a scattering of packet trails from across the
   * system and decide which one is worth flying to. That is real intel
   * carried by the picture rather than by a readout, which is the best kind.
   *
   * A 0.42 exponent rather than linear: mass spans forty to one across the
   * lane classes and a linear map would make a packet invisible next to a
   * bulker. This gives about a five-fold spread — 14,000 km for the
   * smallest, 67,000 for the largest — which is plainly readable without
   * the small ones vanishing.
   *
   * Deliberately NOT reduced by a baffle. A baffle scatters the return so
   * nobody can tell WHO you are; it cannot disguise how much ship went
   * through the hole. Size is honest, detail is not — and that split is
   * what stops the baffle from being an invisibility cloak. */
  var WAKE_RADIUS_REF = 30000;      // km, for a 500 t hull
  var WAKE_RADIUS_REF_TONNES = 500;

  function wakeRadius(tonnes) {
    var m = Math.max(1, tonnes || WAKE_RADIUS_REF_TONNES);
    return WAKE_RADIUS_REF * Math.pow(m / WAKE_RADIUS_REF_TONNES, 0.42);
  }

  /* Where in the system does a wake actually hang?
   *
   * Ships do not drop into slipspace from a parking orbit — they climb out
   * past the last planet first, and they do it on the bearing of wherever
   * they are going. So wakes form a loose ring outside the system, and each
   * one sits on the line toward its own destination.
   *
   * That is worth more than it sounds. It means the pattern of wakes in a
   * system's outer sky IS its trade map: a cluster of red on one bearing is
   * a busy lane, and you can read which way traffic runs before you have
   * scanned a single one of them.
   *
   * The radius is cached on the system because it is a property of the
   * system, not of the wake, and recomputing it per wake per frame would
   * walk every body in the system several times a second. */
  function jumpRingRadius(sys) {
    if (!sys) return 1e9;
    if (sys._jumpRing) return sys._jumpRing;
    var far = 0;
    var bodies = sys.bodies || [];
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      /* Worlds only (bug hunt 2026-11-21): a distant companion star rides
       * the root too, tens to thousands of AU out, and took the ring with
       * her - Mirven's from 2.2 AU to 9.4, Dratara's from 27 to 3,450 -
       * and every wake in 76 systems with it. The close pair's own stars
       * orbit the root as well, inside everything, and are no world either. */
      if (b.kind === 'star' || b.distant) continue;
      if (b.orbit && b.orbit.a > far && b.parentBody === sys.root) far = b.orbit.a;
    }
    /* A system with nothing in orbit — an interstellar locale — still needs
     * a finite answer rather than zero, or every wake would sit on top of
     * the star. It will not be asked for one, but a renderer that divides by
     * this should not be able to find out the hard way. */
    if (far <= 0) far = (sys.root && sys.root.radius ? sys.root.radius : 7e5) * 400;
    sys._jumpRing = far * 1.15;
    return sys._jumpRing;
  }

  /* World position of a wake, given where the system's star is right now.
   * Kept Sim-free — the caller passes the star's position, because this file
   * deliberately knows nothing about how bodies move.
   *
   * SCATTERED, not on a ring. The first version put every wake at exactly
   * `ring` distance along the exact bearing of its destination, which meant
   * every ship that ever used a given lane left its mark on the same point
   * in space — a handful of fixed pins rather than a system with traffic
   * moving through it. Ships do not all leave from the same doorway.
   *
   * So each wake gets a deterministic offset of its own, drawn from its id:
   * a spread of distances from well inside the outermost orbit to somewhat
   * beyond it, and a bearing scattered around — but still BIASED TOWARD —
   * the star it was heading for. The bias is worth keeping: it is what lets
   * a player notice that the marks on one side of the system all point the
   * same way and work out where the traffic goes without scanning anything.
   *
   * Deterministic in the wake's id, so a wake does not wander between frames
   * or between sessions. Cached on the wake because it is asked for every
   * frame by the renderer and the scanner both. */
  function wakePosition(wake, sunPos, radius) {
    if (!wake._off) {
      var rng = new RNG('wake-place|' + wake.id);
      var h1 = rng.next(), h2 = rng.next(), h3 = rng.next(), h4 = rng.next();
      var d = wake.dir;
      /* Two directions perpendicular to the bearing, to spread it sideways
       * and out of the plane without needing any rotation machinery. */
      var up = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      var p1 = cross3(d, up); p1 = norm3(p1);
      var p2 = norm3(cross3(d, p1));
      var a = (h2 - 0.5) * 1.15, b = (h3 - 0.5) * 0.75;
      var v = norm3({
        x: d.x + p1.x * a + p2.x * b,
        y: d.y + p1.y * a + p2.y * b,
        z: d.z + p1.z * a + p2.z * b
      });
      wake._off = { v: v, r: 0.42 + 0.85 * h1, tilt: (h4 - 0.5) * 0.25 };
    }
    var o = wake._off;
    var R = radius * o.r;
    return {
      x: sunPos.x + o.v.x * R,
      y: sunPos.y + o.v.y * R,
      z: sunPos.z + o.v.z * R + radius * o.tilt * 0.10
    };
  }

  function cross3(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }

  function norm3(v) {
    var l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }

  /* ---- reading a wake ----------------------------------------------------
   * How much a wake tells you is a single number — fidelity — built from how
   * strong it still is and how close you got to it. Everything the scan can
   * say is gated behind a threshold on that number, so the degradation is
   * one ordering rather than four independent rules, and the instrument can
   * honestly report WHY it is not telling you more.
   *
   *   > 0.75  everything: destination, when, what class, how heavy
   *   > 0.50  destination, when it left, hull class
   *   > 0.28  destination and roughly when
   *   > 0.10  destination only
   *   below   a bearing, and the knowledge that something went that way
   */
  function scanFidelity(wake, distanceKm) {
    if (!wake) return 0;
    var d = Math.max(0, distanceKm || 0);
    var prox = 1 - (d / WAKE_SCAN_RANGE);
    if (prox <= 0) return 0;
    prox = Math.min(1, prox);
    // Being close cannot invent detail a faint wake never had, so it is a
    // product rather than a sum — and a baffled wake read from point blank
    // still tops out well short of a full read.
    return Math.max(0, Math.min(1, wake.strength * (0.35 + 0.65 * prox)));
  }

  function scanWake(wake, distanceKm) {
    var f = scanFidelity(wake, distanceKm);
    var res = {
      fidelity: f,
      kind: wake ? wake.kind : null,
      inRange: f > 0,
      bearing: wake ? wake.dir : null,
      destination: null,
      destinationName: null,
      departedAt: null,
      timeKnown: false,
      hullClass: null,
      className: null,
      tonnes: null,
      name: null,
      anchored: null,
      note: ''
    };
    if (!wake || f <= 0) { res.note = 'no return'; return res; }

    if (f > 0.10) {
      res.destination = wake.otherStar;
      res.destinationName = wake.otherStar.name;
    } else {
      res.note = 'bearing only — the trail is too thin to name a star';
      return res;
    }
    if (f > 0.28) {
      res.departedAt = wake.kind === 'departure' ? wake.departedAt : wake.arrivesAt;
      res.timeKnown = true;
    }
    if (f > 0.50) {
      res.hullClass = wake.leg.hullClass;
      res.className = wake.leg.className;
      res.name = wake.leg.name;
    }
    if (f > 0.75) {
      res.tonnes = wake.leg.tonnes;
      res.anchored = !!wake.leg.anchor;
      res.note = 'full return';
    } else if (f > 0.50) {
      res.note = 'class resolved, tonnage uncertain';
    } else if (f > 0.28) {
      res.note = 'destination and departure resolved';
    } else {
      res.note = 'destination only — too faint to time';
    }
    if (wake.baffled) res.note += ' · scattered return (baffled)';
    return res;
  }

  /* ---- following ---------------------------------------------------------
   * Having read a wake, can you actually catch it? This is the question the
   * chart wants answered before you spend the fuel, and it is pure
   * arithmetic: they left at a known time at a known speed, you would leave
   * now at yours, and either you overhaul them before the far end or you do
   * not.
   *
   * Returns the fraction of the corridor at which you would draw level. Over
   * 1 means they land first and the chase was never on. */
  function pursuit(distanceLy, targetTonnes, targetDepartedAt, chaserTonnes, now, throttle) {
    var tCross = transitSeconds(distanceLy, targetTonnes);
    var cRate = corridorRate(distanceLy, chaserTonnes, throttle === undefined ? 1 : throttle);
    var tRate = 1 / tCross;
    var head = Math.max(0, now - targetDepartedAt) * tRate;   // their progress now
    if (head >= 1) return { possible: false, at: Infinity, seconds: Infinity, headStart: head };
    if (cRate <= tRate) return { possible: false, at: Infinity, seconds: Infinity, headStart: head };
    var seconds = head / (cRate - tRate);
    var at = cRate * seconds;
    return {
      possible: at <= 1,
      at: at,
      seconds: seconds,
      headStart: head,
      /* Once level, you still have to HOLD them for a lock, and the corridor
       * may run out first. The chart quotes the margin so the decision is
       * made before the fuel is spent, not after. */
      remainingSeconds: at <= 1 ? (1 - at) / cRate : 0
    };
  }

  /* ---- the corridor ------------------------------------------------------
   * A jump used to be seven seconds of animation with the controls dead.
   * It still is, MOST of the time, and that is deliberate: a routine hop
   * down an empty lane should not become a thirty-second chore just because
   * the corridor is now a place. The tunnel only wakes up when there is
   * somebody in it with you.
   *
   * Time inside runs on a fixed conversion — so many transit-hours per real
   * second — applied identically to you and to everyone else. That is what
   * keeps the closing rates honest: a freighter that is a quarter your speed
   * in hours per light year is a quarter your speed on screen. When nothing
   * is within reach the whole thing compresses hard, so an empty twelve
   * light year haul is still over in a few seconds; the compression drops to
   * 1x the moment anyone is close enough to matter, and that transition is
   * itself the signal that you are no longer alone.
   *
   * Traffic comes from the lane timetable and nowhere else. If you jump
   * somewhere no scheduled service runs, the corridor is empty and always
   * will be — which quietly makes lanes worth knowing, and makes a scanned
   * wake worth more than the destination written on it. */
  var HOURS_PER_REAL_SECOND = 0.75;      // corridor time compression, base
  var SIM_PER_REAL = HOURS_PER_REAL_SECOND * 3600;
  var IDLE_COMPRESS = 9;                 // when nobody is near, get on with it
  var ENGAGE_LY = 0.45;                  // close enough to stop compressing
  var LOCK_RANGE_LY = 0.08;              // close enough to build a lock
  var CONTACT_SCAN_LY = 2.5;             // close enough to appear on the board
  var HUNTER_LAG = 0.06;                 // how far past a fork you are when a hunter merges behind you

  /* Who else is on this lane during the crossing? Pure timetable — the same
   * function of (seed, t) that draws the wakes, asked a slightly different
   * question. A contact is a snapshot, not an object with a life of its own;
   * it only becomes real if you actually catch it. */
  function corridorTraffic(galaxy, fromStar, toStar, t) {
    if (!galaxy || !fromStar || !toStar) return [];
    var want = laneId(fromStar, toStar);
    var lanes = lanesFrom(galaxy, fromStar);
    var lane = null;
    for (var i = 0; i < lanes.length; i++) if (lanes[i].id === want) lane = lanes[i];
    if (!lane) return [];      // no scheduled service: an empty corridor

    var out = [];
    for (var j = 0; j < lane.legs.length; j++) {
      var leg = lane.legs[j];
      var st = runState(lane, leg, t);
      if (!st || !st.inTransit) continue;
      /* Which way along OUR corridor are they going? We measure progress
       * from our own origin, so a ship travelling the other way has its
       * progress mirrored — otherwise a head-on contact would appear to be
       * running alongside us. */
      var sameWay = st.from.id === fromStar.id;
      out.push({
        id: lane.id + ':' + leg.idx,
        name: leg.name,
        cls: leg.cls,
        className: leg.className,
        color: leg.color,
        tonnes: leg.tonnes,
        hullClass: leg.hullClass,
        anchor: leg.anchor,
        baffle: leg.baffle,
        sameWay: sameWay,
        hostile: false,
        progress: sameWay ? st.progress : (1 - st.progress),
        /* Their rate along OUR corridor, signed. They fly their own
         * timetable at neutral throttle — nobody else is racing. */
        rate: (sameWay ? 1 : -1) / st.leg.cross,
        departedAt: st.departedAt,
        arrivesAt: st.arrivesAt
      });
    }
    return out;
  }

  /* Is anybody hunting the PLAYER on this crossing?
   *
   * Deterministic in the lane, the departure, and how permissive the space
   * is — not a die rolled every time you press jump, because a threat you
   * can re-roll by reloading is not a threat. Gated on being worth robbing:
   * a broke pilot in an empty hull is not worth the reaction mass, which is
   * the same economics that make YOU pick your targets.
   *
   * Crime score is the local government's permissivity, the number the
   * contraband and police-scan mechanics already read. Lawless space is
   * where this happens, which is exactly what makes an escort contract
   * through it worth paying for. */
  var HUNT_FLOOR_VALUE = 4000;           // credits of cargo worth crossing for

  function corridorHunter(galaxy, fromStar, toStar, t, opts) {
    opts = opts || {};
    var crime = Math.max(opts.crimeFrom || 0, opts.crimeTo || 0);
    if (crime <= 0) return null;
    var worth = (opts.cargoValue || 0) + (opts.contraband ? 9000 : 0);
    if (worth < HUNT_FLOOR_VALUE) return null;

    /* One draw per lane per departure window, so the same jump at the same
     * moment always has the same answer. */
    var window = Math.floor(t / 3600);
    var rng = new RNG('corridor-hunt|' + (galaxy ? galaxy.seed : '') + '|' +
                      laneId(fromStar, toStar) + '|' + window);

    var chance = 0.04 + (crime / 100) * 0.30;
    if (worth > 20000) chance += 0.08;
    if (!rng.chance(chance)) return null;

    /* Interdictors are light and medium hulls. Nobody hunts in a bulker —
     * you cannot catch anything in one, which is the same reason the player
     * cannot either. */
    var heavy = rng.chance(0.35);
    var tonnes = heavy ? Math.round(rng.range(260, 520)) : Math.round(rng.range(110, 195));
    return {
      id: 'hunter:' + laneId(fromStar, toStar) + ':' + window,
      name: 'The ' + rng.pick(['Gallows', 'Cutwater', 'Shrike', 'Ferrymark',
                               'Blackwake', 'Tallowman', 'Riven', 'Coldiron']),
      cls: 'pirate',
      className: heavy ? 'heavy interdictor' : 'interdictor',
      color: '#ff8a76',
      tonnes: tonnes,
      hullClass: hullClassFor(tonnes).id,
      anchor: null,
      baffle: null,
      sameWay: true,
      hostile: true,
      /* They enter behind you and run you down, which is the only way this
       * reads as being hunted rather than ambushed. */
      progress: -0.06,
      rate: 0,          // filled in by openCorridor, which knows the distance
      departedAt: t,
      arrivesAt: t
    };
  }

  /* ---- the web, and its junctions (2026-12-17) ---------------------------
   * Astra: slipspace is "a kind of network of veins and arteries that follow
   * the dark matter that links up all the stars and galaxies together", and
   * interdiction points are "like a Y-shaped junction in your travel point
   * through an area".
   *
   * So a corridor is not a private tube. It runs along a filament, and the
   * filament is shared: two lanes that leave the same star in nearly the
   * same direction ride one trunk until they have drifted a filament's width
   * apart, and there the trunk forks. A Y. The same happens coming in, where
   * another lane's filament merges into yours before the star.
   *
   * Where the fork falls is geometry, not a die. Two straight lines leaving
   * one star at an angle theta are s*sin(theta) apart a distance s out, so
   * they part where that reaches WEB_WIDTH_LY. A narrow angle forks far out,
   * a wide one forks at the star and is no junction at all. Pure in the two
   * stars and their lanes, so the same jump always passes the same forks,
   * and nothing is stored.
   *
   * Each junction carries `side`, the angle round your tube the branch leaves
   * by (0 is the galaxy's up, projected square to your heading), so the
   * render can open the branch on the wall it would really be on. */
  var WEB_WIDTH_LY = 0.6;          // how far apart two filaments are once they have parted
  var JUNCTION_MIN = 0.06;         // closer to a star than this, the fork is the star itself
  var JUNCTION_MAX = 0.45;         // and no fork lies past the middle from the end it belongs to

  function sub3(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function dot3(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function unit3(a) { var l = Math.sqrt(dot3(a, a)) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }
  function cross3(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }

  function corridorJunctions(galaxy, from, to) {
    if (!galaxy || !from || !to) return [];
    var d = dist3(from, to);
    if (!(d > 0)) return [];
    var D = unit3(sub3(to, from));
    /* The tube's own frame: up is the galaxy's up made square to D. */
    var up = Math.abs(D.z) < 0.95 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var upP = unit3(sub3(up, { x: D.x * dot3(up, D), y: D.y * dot3(up, D), z: D.z * dot3(up, D) }));
    var right = cross3(D, upP);
    var out = [];
    var ends = [{ at: from, other: to, dir: D, end: 'from' },
                { at: to, other: from, dir: { x: -D.x, y: -D.y, z: -D.z }, end: 'to' }];
    for (var e = 0; e < ends.length; e++) {
      var E = ends[e], lanes = lanesFrom(galaxy, E.at);
      for (var i = 0; i < lanes.length; i++) {
        var L = lanes[i];
        var n = L.a.id === E.at.id ? L.b : L.a;
        if (n.id === E.other.id) continue;
        var B = unit3(sub3(n, E.at));
        var c = Math.max(-1, Math.min(1, dot3(B, E.dir)));
        var sinT = Math.sqrt(1 - c * c);
        if (c <= 0 || sinT < 1e-6) continue;
        var s = WEB_WIDTH_LY / sinT;
        /* Neither past the far star nor further than the neighbour itself:
         * a fork cannot happen beyond where the branch is going. */
        if (s > dist3(E.at, n)) continue;
        var frac = s / d;
        if (frac < JUNCTION_MIN || frac > JUNCTION_MAX) continue;
        var perp = sub3(B, { x: D.x * dot3(B, D), y: D.y * dot3(B, D), z: D.z * dot3(B, D) });
        out.push({
          progress: E.end === 'from' ? frac : 1 - frac,
          end: E.end,                     // 'from': it forks away; 'to': it merges in
          toward: n.id, towardName: n.name,
          angleDeg: Math.acos(c) * 180 / Math.PI,
          side: Math.atan2(dot3(perp, upP), dot3(perp, right))
        });
      }
    }
    out.sort(function (a, b) { return a.progress - b.progress; });
    return out;
  }

  /* Open a corridor. `opts` carries the galaxy, the two stars, the player's
   * all-up mass, the sim time of departure, and whatever the local crime
   * situation is. */
  function openCorridor(opts) {
    var lightYears = opts.distanceLy !== undefined
      ? opts.distanceLy : dist3(opts.from, opts.to);
    var tonnes = opts.tonnes || 0;

    var contacts = corridorTraffic(opts.galaxy, opts.from, opts.to, opts.t || 0);
    var junctions = corridorJunctions(opts.galaxy, opts.from, opts.to);
    var hunter = corridorHunter(opts.galaxy, opts.from, opts.to, opts.t || 0, opts);
    if (hunter) {
      /* A hunter is fast by construction — they are here to catch you, and
       * a hunter you outrun without trying is set dressing. Fifteen percent
       * on top of your own nominal rate, so you cannot simply hold full
       * throttle and be safe: you have to spend, or fight, or be anchored. */
      hunter.rate = corridorRate(lightYears, tonnes, 0) * 1.15;
      /* THEY COME IN AT A Y (2026-12-17). A hunter does not appear from
       * nowhere six percent behind you: they wait down a branch and merge
       * into your filament at its first fork once you are past it, which
       * is the same six percent behind you, arrived at honestly. Until
       * then they are not in your tube at all (`dormant`): off the board,
       * not moving, not counted as near. A lane with no fork on the near
       * side leaves the old entry, behind you from the start. */
      var forks = junctions.filter(function (j) { return j.end === 'from'; });
      if (forks.length) {
        hunter.dormant = true;
        hunter.joinAt = forks[0].progress;
        hunter.joinVia = forks[0].towardName;
        hunter.progress = forks[0].progress;
      }
      contacts.push(hunter);
    }

    return {
      from: opts.from, to: opts.to,
      distanceLy: lightYears,
      tonnes: tonnes,
      anchor: opts.anchor || null,
      departT: opts.t || 0,
      crossSeconds: transitSeconds(lightYears, tonnes),
      progress: 0,
      throttle: 0,
      contacts: contacts,
      junctions: junctions,
      /* The player's lock on somebody, and somebody's lock on the player.
       * Two separate numbers because both can be climbing at once, and the
       * instrument has to be able to show a pilot losing a race it is also
       * winning. */
      lockOn: null, lock: 0,
      huntedBy: null, huntLock: 0,
      elapsedReal: 0,
      compress: IDLE_COMPRESS,
      live: contacts.length > 0,
      outcome: null,            // 'arrived' | 'tore' | 'torn'
      events: []
    };
  }

  /* Range along the corridor to a contact, in light years, signed: positive
   * means they are ahead of you. */
  function contactRange(cor, c) {
    return (c.progress - cor.progress) * cor.distanceLy;
  }

  /* One frame. dtReal is real seconds; `input` carries the throttle and
   * whether the interdiction trigger is held. Returns the corridor state,
   * with anything worth saying pushed onto `events`. */
  function advanceCorridor(cor, dtReal, input, ship) {
    input = input || {};
    cor.events.length = 0;
    if (cor.outcome) return cor;

    cor.throttle = Math.max(-1, Math.min(1, input.throttle || 0));

    /* Reaction mass first, and if the tank is dry the throttle goes with
     * it — a corridor held open on an empty tank would be free speed. */
    if (ship) {
      var burn = corridorBurn(cor.throttle) * dtReal;
      if (burn > 0) {
        if ((ship.thrusterFuel || 0) <= 0) { cor.throttle = 0; }
        else ship.thrusterFuel = Math.max(0, ship.thrusterFuel - burn);
      }
    }

    /* A hunter waiting down a branch merges in once you are HUNTER_LAG past
     * the fork, and says so: the moment the Y behind you is no longer
     * empty is the moment you know. */
    for (var w = 0; w < cor.contacts.length; w++) {
      var wc = cor.contacts[w];
      if (wc.dormant && cor.progress >= wc.joinAt + HUNTER_LAG) {
        wc.dormant = false;
        wc.progress = wc.joinAt;
        cor.events.push({ kind: 'merge', contact: wc, via: wc.joinVia });
      }
    }

    /* Compression. Anyone within ENGAGE_LY drops it to real time; that
     * change of pace IS the warning, and it wants no separate alarm. */
    var nearest = null, nearestAbs = Infinity;
    for (var i = 0; i < cor.contacts.length; i++) {
      if (cor.contacts[i].dormant) continue;
      var d = Math.abs(contactRange(cor, cor.contacts[i]));
      if (d < nearestAbs) { nearestAbs = d; nearest = cor.contacts[i]; }
    }
    var wasCompressed = cor.compress > 1;
    cor.compress = (nearestAbs <= ENGAGE_LY) ? 1 : IDLE_COMPRESS;
    if (wasCompressed && cor.compress === 1 && nearest) {
      cor.events.push({ kind: 'contact', contact: nearest });
    }

    var dtSim = dtReal * cor.compress * SIM_PER_REAL;

    /* Move everybody. Contacts fly their own timetable; only the player has
     * a throttle, because only the player is trying to do something. */
    cor.progress += corridorRate(cor.distanceLy, cor.tonnes, cor.throttle) * dtSim;
    for (var j = 0; j < cor.contacts.length; j++) {
      if (cor.contacts[j].dormant) continue;
      cor.contacts[j].progress += cor.contacts[j].rate * dtSim;
    }
    cor.elapsedReal += dtReal;

    /* --- the player's lock ------------------------------------------- */
    var target = null;
    if (input.lockHeld) {
      /* Whoever is closest and inside lock range, going the same way. A
       * head-on contact crosses in a moment and cannot be held. */
      var best = null, bestAbs = Infinity;
      for (var k = 0; k < cor.contacts.length; k++) {
        var c = cor.contacts[k];
        if (!c.sameWay || c.dormant) continue;
        var r = Math.abs(contactRange(cor, c));
        if (r <= LOCK_RANGE_LY && r < bestAbs) { bestAbs = r; best = c; }
      }
      target = best;
    }
    if (target) {
      if (cor.lockOn && cor.lockOn !== target.id) cor.lock = 0;
      cor.lockOn = target.id;
      var rate = lockRate(cor.tonnes, target.tonnes, target.anchor);
      if (rate <= 0) {
        cor.lock = 0;
        cor.cannotHold = true;
      } else {
        cor.cannotHold = false;
        cor.lock = Math.min(1, cor.lock + rate * dtReal);
        if (cor.lock >= 1) {
          var cost = tearCost(target.tonnes);
          if (ship && (ship.thrusterFuel || 0) < cost) {
            cor.lock = 0;
            cor.events.push({ kind: 'tearFailed', contact: target, need: cost });
          } else {
            if (ship) ship.thrusterFuel = Math.max(0, ship.thrusterFuel - cost);
            cor.outcome = 'tore';
            cor.tornContact = target;
            cor.events.push({ kind: 'tore', contact: target, cost: cost });
            return cor;
          }
        }
      }
    } else {
      cor.cannotHold = false;
      if (cor.lock > 0) cor.lock = Math.max(0, cor.lock - dtReal / LOCK_RELEASE);
      if (cor.lock <= 0) cor.lockOn = null;
    }

    /* --- somebody's lock on the player -------------------------------- */
    var hunter = null;
    for (var m = 0; m < cor.contacts.length; m++) {
      if (!cor.contacts[m].hostile || cor.contacts[m].dormant) continue;
      if (Math.abs(contactRange(cor, cor.contacts[m])) <= LOCK_RANGE_LY) {
        hunter = cor.contacts[m];
        break;
      }
    }
    if (hunter) {
      cor.huntedBy = hunter.id;
      var hRate = lockRate(hunter.tonnes, cor.tonnes, cor.anchor);
      /* Two different things the instrument has to be able to say, and an
       * early version conflated them: the anchor is WORKING (fitted, engaged,
       * making this take far longer than it otherwise would) and the anchor
       * is REFUSING (this attacker cannot finish the lock at all, ever).
       * Reporting only the second meant that in the ordinary case — an
       * anchor buying you five minutes instead of forty seconds — the panel
       * said nothing at all, and the most expensive module in the game
       * appeared to do nothing during the one event it was bought for. */
      cor.anchorHolding = !!cor.anchor;
      cor.anchorRefusing = cor.anchorHolding && hRate <= 0;
      /* How much longer this is taking than it would with nothing fitted —
       * the honest number to put next to the bar. */
      cor.anchorFactor = cor.anchorHolding
        ? (lockRate(hunter.tonnes, cor.tonnes, null) / Math.max(hRate, 1e-9))
        : 1;
      if (hRate > 0) {
        var before = cor.huntLock;
        cor.huntLock = Math.min(1, cor.huntLock + hRate * dtReal);
        if (before < 0.5 && cor.huntLock >= 0.5) {
          cor.events.push({ kind: 'huntWarn', contact: hunter });
        }
        if (cor.huntLock >= 1) {
          cor.outcome = 'torn';
          cor.tornBy = hunter;
          cor.events.push({ kind: 'torn', contact: hunter });
          return cor;
        }
      } else {
        cor.huntLock = 0;
      }
    } else {
      cor.anchorHolding = false;
      cor.anchorRefusing = false;
      cor.anchorFactor = 1;
      if (cor.huntLock > 0) cor.huntLock = Math.max(0, cor.huntLock - dtReal / LOCK_RELEASE);
      if (cor.huntLock <= 0) cor.huntedBy = null;
    }

    if (cor.progress >= 1) {
      cor.progress = 1;
      cor.outcome = 'arrived';
      cor.events.push({ kind: 'arrived' });
    }
    return cor;
  }

  /* How much sim time has actually elapsed inside the corridor so far. The
   * epoch clock reads from this, so the days still tick visibly past — which
   * was always the point of making a jump cost time. */
  function corridorClock(cor) {
    return cor.departT + cor.progress * cor.crossSeconds;
  }

  /* Contacts worth drawing on the board: near enough to see, sorted by how
   * close they are. */
  function corridorBoard(cor) {
    var out = [];
    for (var i = 0; i < cor.contacts.length; i++) {
      var c = cor.contacts[i];
      if (c.dormant) continue;
      var r = contactRange(cor, c);
      if (Math.abs(r) > CONTACT_SCAN_LY) continue;
      out.push({
        contact: c, range: r,
        inLockRange: Math.abs(r) <= LOCK_RANGE_LY,
        closing: (corridorRate(cor.distanceLy, cor.tonnes, cor.throttle) - c.rate) *
                 (r > 0 ? 1 : -1) > 0,
        holdable: c.sameWay && canHold(cor.tonnes, c.tonnes, c.anchor),
        tearCost: tearCost(c.tonnes)
      });
    }
    out.sort(function (a, b) { return Math.abs(a.range) - Math.abs(b.range); });
    return out;
  }

  /* ---- being torn out ----------------------------------------------------
   * Where you land, and the promise that you can always leave again.
   *
   * The interstellar position is the honest one: a fraction of the way along
   * the line between two stars. The nearer of the two is the one you will
   * limp to, and the reserve guarantee is written in terms of THAT distance
   * — enough fuel to make the jump, plus six percent, because a reserve that
   * is exactly enough is not a reserve. */
  var RESERVE_MARGIN = 1.06;

  function dropPoint(fromStar, toStar, progress) {
    var p = Math.max(0, Math.min(1, progress));
    return {
      x: fromStar.x + (toStar.x - fromStar.x) * p,
      y: fromStar.y + (toStar.y - fromStar.y) * p,
      z: fromStar.z + (toStar.z - fromStar.z) * p,
      progress: p,
      from: fromStar,
      to: toStar,
      nearer: p < 0.5 ? fromStar : toStar,
      nearerLy: Math.min(p, 1 - p) * dist3(fromStar, toStar)
    };
  }

  /* Top a ship's jump tank up to the minimum that reaches the nearer star.
   * Returns how much was granted, so the game can SAY so — a reserve that
   * silently appears is indistinguishable from a bug, and a player who
   * thinks the fuel gauge lies will stop trusting every other instrument. */
  function grantReserve(ship, drop, fuelPerLyPerTonne) {
    var k = fuelPerLyPerTonne || 0.016;
    var need = drop.nearerLy * k * allUpMass(ship) * RESERVE_MARGIN;
    if (ship.fuel >= need) return 0;
    var granted = need - ship.fuel;
    ship.fuel = Math.min(ship.fuelCap !== undefined ? ship.fuelCap : need, need);
    return granted;
  }

  /* ---- THE ARRIVAL: BRAKING ON THE SHIELD (2026-12-17) ---------------------
   * Astra: "a ship coming out of slip space and decelerating using its
   * shields. Which should light up like UV and then visible and then" (and on
   * the call, infrared as it cools). Then: "I still want the sort of arcing,
   * torn open rift behind the ship that arrives ... the color of the arrival
   * wake." Prototyped as a standalone page first, at Astra's request; these
   * numbers are the ones that page settled on.
   *
   * WHAT THE CURVE IS. She comes out of the blue rift carrying corridor speed
   * and sheds it against the shield. The drag goes as v squared (an aerobrake
   * against what the exit tore loose) plus a small constant field term, which
   * is what lets her actually stop instead of coasting forever on 1/t. The
   * shield has to swallow force times speed, about v cubed. It radiates as a
   * blackbody (T^4) and also dumps into the ship's sinks (the linear SINK
   * term). A pure T^4 radiator lingers at a few thousand kelvin for minutes,
   * which is true and makes the last colour outstay its welcome by a factor of
   * twenty.
   *
   * VISUAL, AND ON THE REAL CLOCK. The jump has already put her where she is
   * going at the speed she is going; this is the look of the last of the
   * corridor being thrown off, not a second set of physics fighting the
   * first. It runs on wall-clock seconds like the lightning (tearBolts), so
   * time warp cannot turn it into a strobe, and it is a pure function of the
   * seconds since she came out: the same arrival looks the same every time,
   * and a test can sample it anywhere.
   *
   * The constants were tuned so each band gets a few seconds of screen:
   * about 6 s ultraviolet, 3 s visible, 5 s infrared, 17 s in all. */
  var ARRIVAL_K = 0.8, ARRIVAL_B = 0.04, ARRIVAL_LAG = 6, ARRIVAL_SINK = 0.5;
  var ARRIVAL_T0 = 30000;            // K: what the shield reaches as she comes out
  var ARRIVAL_STRETCH = 1.5;         // real seconds per curve second
  var ARRIVAL_SIM = 11;              // curve seconds, by when she is cold
  var ARRIVAL_SECONDS = ARRIVAL_SIM * ARRIVAL_STRETCH;
  /* THE DRAG TAKES A FACTOR (2026-12-21). Astra: "for the braking can we have
   * the shields turned up higher for faster braking, but at the cost of
   * brightening or lengthening the amount of time the shields respond to
   * being impinged upon by solar wind?" The shield pips she holds as she
   * comes out scale the v-squared term (shieldbrake.js has the table and the
   * price). The constant field term is left alone: it is the drive's, not
   * the shield's. P0 is left alone too, so a harder brake swallows more
   * power and burns hotter, and a softer one runs longer and redder.
   *
   * Factor 1 is the curve as it was, value for value: same table, same
   * length. Any other factor gets its own table, kept by factor, and runs
   * until she has both stopped and gone cold (under 800 K, where
   * arrivalBand stops drawing), because a soft brake outlasts the eleven
   * curve seconds the plain one was cut to: measured (tools/measure-brake.js)
   * x0.4 stops at 16.3 s and is cold at 18.5, x2.2 at 8.0 and 11.6. Capped
   * at fourteen curve seconds, and the factor at 0.2 to 4, so no caller can
   * ask for an endless table. */
  var ARRIVAL_SIM_MAX = 14, ARRIVAL_F_MIN = 0.2, ARRIVAL_F_MAX = 4;
  var ARRIVAL_TABLES = {};
  /* TO THE NEAREST TWENTIETH (2026-12-21, review). The cap above bounds one
   * table, not how many: a part-paid brake has a factor anywhere between 1
   * and the full one, the jump page asks for its stopping time every frame,
   * and a shield recharging under it made a new table each time. Measured,
   * 600 frames left 600 tables and 20 MB. Steps of 0.05 keep the five
   * factors on the brake table exact and leave at most 77 tables; the
   * coarsest step moves the stopping time by about a tenth of a second,
   * which the jump page rounds away. */
  var ARRIVAL_F_STEP = 0.05;
  function arrivalFactor(f) {
    if (!(typeof f === 'number' && f > 0)) return 1;
    f = Math.round(f / ARRIVAL_F_STEP) * ARRIVAL_F_STEP;
    /* 13 x 0.05 is 0.6500000000000001: name each step once, as the short
     * decimal, so 0.65 and its neighbours in floating point share a table. */
    f = Math.round(f * 100) / 100;
    return Math.max(ARRIVAL_F_MIN, Math.min(ARRIVAL_F_MAX, f));
  }
  function arrivalTable(f) {
    f = arrivalFactor(f);
    if (ARRIVAL_TABLES[f]) return ARRIVAL_TABLES[f];
    var cap = (f === 1 ? ARRIVAL_SIM : ARRIVAL_SIM_MAX) * 100 + 2;
    var u = new Float64Array(cap), th = new Float64Array(cap), ds = new Float64Array(cap);
    var uu = 1, tt = 0, dd = 0, k = 0, dt = 0.0005, P0 = ARRIVAL_K + ARRIVAL_B;
    var stop = null, n = cap;
    for (var i = 0; k < n; i++) {
      if (i * dt >= k * 0.01 - 1e-9) {
        u[k] = uu; th[k] = tt; ds[k] = dd; k++;
        /* Any factor but 1: the table ends a fifth of a curve second after
         * she is stopped and cold. */
        if (f !== 1 && n === cap && uu <= 0 && tt * ARRIVAL_T0 < 800) n = Math.min(cap, k + 20);
      }
      var a = uu > 0 ? f * ARRIVAL_K * uu * uu + ARRIVAL_B : 0;
      var P = uu > 0 ? uu * a / P0 : 0;
      dd += uu * dt;
      uu = Math.max(0, uu - a * dt);
      if (stop === null && uu <= 0) stop = (i + 1) * dt;
      tt = Math.max(0, tt + dt * (ARRIVAL_LAG * (P - tt * tt * tt * tt) - ARRIVAL_SINK * tt));
    }
    var tb = { u: u, th: th, ds: ds, n: n,
               stop: (stop === null ? (n - 2) / 100 : stop) * ARRIVAL_STRETCH,
               seconds: f === 1 ? ARRIVAL_SECONDS : (n - 2) / 100 * ARRIVAL_STRETCH };
    ARRIVAL_TABLES[f] = tb;
    return tb;
  }
  /* Real seconds until she has stopped, and until it is over, at a factor. */
  function arrivalStop(f) { return arrivalTable(f).stop; }
  function arrivalSeconds(f) { return arrivalTable(f).seconds; }
  /* `sec` is real seconds since she came out of the rift. Returns how much
   * of her exit speed is left (u, 1 to 0), the shield's temperature in
   * kelvin, how far she has run in units of (exit speed x one curve second),
   * the band her emission peaks in, and whether it is over. `f` is the drag
   * factor (2026-12-21, above); left out, it is 1. */
  function arrivalBrake(sec, f) {
    var tb = arrivalTable(f);
    var x = Math.max(0, sec || 0) / ARRIVAL_STRETCH * 100;
    if (!(x < tb.n - 1.001)) x = tb.n - 1.001;
    var i = Math.floor(x), fr = x - i;
    var lerp = function (arr) { return arr[i] * (1 - fr) + arr[i + 1] * fr; };
    var T = lerp(tb.th) * ARRIVAL_T0;
    return { u: lerp(tb.u), T: T, run: lerp(tb.ds), band: arrivalBand(T),
             done: !(sec < tb.seconds) };
  }
  /* Where a blackbody at T peaks (Wien: 2.898e6 nm K / T), named. The edges
   * are the edges of what an eye sees, 380 and 750 nm; 800 K is about where
   * a warm thing stops being worth drawing at all. */
  function arrivalBand(T) {
    return T > 7600 ? 'uv' : T > 3860 ? 'visible' : T > 800 ? 'ir' : 'cold';
  }

  /* ---- AND THE RIFT SHE CAME OUT OF ---------------------------------------
   * The tear right behind her: the same blue rift the tunnel ends in, left
   * gaping at her back. It rips open in a third of a second, gapes, and
   * closes over about ten, and what is left is the arrival wake already
   * placed farther back (main.js leaveOwnWake), which hangs there for hours.
   * Arcs jump from its lips to her shield for the first moments, while she is
   * still close enough to be reached, and snap as she pulls clear.
   * `open` is how far the rip has torn (it reaches full height first), `gape`
   * its width (0 once closed), `reach` the arcs to the hull. */
  function arrivalRift(sec) {
    var s = Math.max(0, sec || 0);
    var sm = function (t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
    var open = sm(s / 0.35);
    var close = 1 - sm((s - 2.5) / 9);
    return { open: open, gape: open * close, alpha: Math.min(1, open * 1.5) * close,
             reach: Math.max(0, 1 - s / 1.8), done: s >= 11.5 };
  }

  var Slipspace = {
    ARRIVAL_T0: ARRIVAL_T0,
    ARRIVAL_SECONDS: ARRIVAL_SECONDS,
    arrivalBrake: arrivalBrake,
    arrivalStop: arrivalStop,
    arrivalSeconds: arrivalSeconds,
    arrivalBand: arrivalBand,
    arrivalRift: arrivalRift,
    HULL_CLASSES: HULL_CLASSES,
    hullClassFor: hullClassFor,
    hullClassById: hullClassById,
    CLASS_TYPICAL: CLASS_TYPICAL,
    classTypicalTonnes: classTypicalTonnes,
    allUpMass: allUpMass,

    BASE_HOURS_PER_LY: BASE_HOURS_PER_LY,
    HOURS_PER_LY_PER_100T: HOURS_PER_LY_PER_100T,
    MAX_HOURS_PER_LY: MAX_HOURS_PER_LY,
    hoursPerLy: hoursPerLy,
    hoursPerLyFor: hoursPerLyFor,
    militaryClass: militaryClass,
    civilClass: civilClass, civilRunning: civilRunning, rangeFactor: rangeFactor, hasDriveCore: hasDriveCore,
    CIVIL_FACTOR: CIVIL_FACTOR, RANGE_BY_CLASS: RANGE_BY_CLASS,
    burnsMilfuel: burnsMilfuel, milFuelCap: milFuelCap, milFuelOf: milFuelOf, milFuelFromHold: milFuelFromHold,
    MILFUEL_TANK_SHARE: MILFUEL_TANK_SHARE,
    milRunning: milRunning,
    militaryBurn: militaryBurn,
    MIL_FACTOR: MIL_FACTOR,
    MIL_FUEL_PER_LY_PER_TONNE: MIL_FUEL_PER_LY_PER_TONNE,
    MIL_WASTE_PER_SLUG: MIL_WASTE_PER_SLUG,
    transitSeconds: transitSeconds,

    MODULES: MODULES,
    modulePrice: modulePrice,
    fittedClass: fittedClass,
    moduleEffective: moduleEffective,

    LOCK_SECONDS: LOCK_SECONDS,
    LOCK_RELEASE: LOCK_RELEASE,
    ANCHOR_BLEED: ANCHOR_BLEED,
    TEAR_MASS_PER_100T: TEAR_MASS_PER_100T,
    pullOf: pullOf,
    resistOf: resistOf,
    lockRate: lockRate,
    canHold: canHold,
    lockTime: lockTime,
    tearCost: tearCost,

    THROTTLE_BAND: THROTTLE_BAND,
    THROTTLE_UP: THROTTLE_UP,
    THROTTLE_DOWN: THROTTLE_DOWN,
    BOOST_MASS_PER_HOUR: BOOST_MASS_PER_HOUR,
    throttleScale: throttleScale,
    corridorRate: corridorRate,
    corridorBurn: corridorBurn,

    HOURS_PER_REAL_SECOND: HOURS_PER_REAL_SECOND,
    SIM_PER_REAL: SIM_PER_REAL,
    IDLE_COMPRESS: IDLE_COMPRESS,
    ENGAGE_LY: ENGAGE_LY,
    LOCK_RANGE_LY: LOCK_RANGE_LY,
    CONTACT_SCAN_LY: CONTACT_SCAN_LY,
    HUNT_FLOOR_VALUE: HUNT_FLOOR_VALUE,
    corridorTraffic: corridorTraffic,
    corridorHunter: corridorHunter,
    openCorridor: openCorridor,
    advanceCorridor: advanceCorridor,
    contactRange: contactRange,
    corridorClock: corridorClock,
    corridorBoard: corridorBoard,

    LANE_NEIGHBOURS: LANE_NEIGHBOURS,
    LANE_MAX_LY: LANE_MAX_LY,
    LANE_CLASSES: LANE_CLASSES,
    laneId: laneId,
    lanesFrom: lanesFrom,
    corridorJunctions: corridorJunctions,
    WEB_WIDTH_LY: WEB_WIDTH_LY,
    runState: runState,
    runsAt: runsAt,
    bearing: bearing,

    WAKE_LIFE: WAKE_LIFE,
    WAKE_HALF_LIFE: WAKE_HALF_LIFE,
    wakeDecay: wakeDecay,
    WAKE_SCAN_RANGE: WAKE_SCAN_RANGE,
    wakesAt: wakesAt,
    jumpRingRadius: jumpRingRadius,
    wakePosition: wakePosition,
    wakeRadius: wakeRadius,
    WAKE_RADIUS_REF: WAKE_RADIUS_REF,
    scanFidelity: scanFidelity,
    scanWake: scanWake,

    pursuit: pursuit,
    RESERVE_MARGIN: RESERVE_MARGIN,
    dropPoint: dropPoint,
    grantReserve: grantReserve
  };

  global.Slipspace = Slipspace;
  if (typeof module !== 'undefined' && module.exports) module.exports = Slipspace;
})(typeof window !== 'undefined' ? window : globalThis);
