/* generate.js — the universe, from one number.
 *
 * Everything below is derived from the seed through NAMED substreams
 * (rng.fork). That means the star's properties don't depend on how many
 * moons we happened to roll, and adding a new feature next week won't
 * rewrite systems that already exist. Seed "kawartha" is the same star
 * system today, next month, and after we add hyperspace.
 *
 * The generator also enforces physical constraints rather than hoping for
 * them: no crossing orbits, nothing orbiting inside its parent's surface,
 * and no moon or station outside its parent's Hill sphere (where the star
 * would tear it away). Those are checked by the test suite over 200 seeds.
 */
(function (global) {
  'use strict';

  var V = global.V || require('./vec3.js');
  var K = global.Kepler || require('./kepler.js');
  var RNG = global.RNG || require('./rng.js');
  var Eco = global.Economy || require('./economy.js');

  /* ---- the reference ship ----------------------------------------------
   * The player's hull lives here rather than in sim.js because the WORLD
   * has to be built around it. A starport is only a starport if a loaded
   * ship can get off the pad again, so the generator needs to know what a
   * ship can do before it decides where ports may exist — and if that
   * number were duplicated in two files it would drift, and the drift would
   * show up as a world you can land on and never leave.
   *
   * kN divided by tonnes is exactly m/s^2, so MAX_SURFACE_G below is
   * directly comparable to a world's surface gravity.
   *
   * The margin is not decoration. Thrust equal to weight is a hover, not a
   * launch: you would sit on the pad burning reaction mass forever. 1.15
   * says a fully laden ship must be able to climb at about 1.6 m/s^2 off
   * the worst pad in the galaxy. */
  /* THIS THRUST IS A FLOOR, NOT THE TALON'S. It was the Talon's once, and
   * the hulls have since been given half as much again — but MAX_SURFACE_G
   * below is derived from it, and MAX_SURFACE_G decides which worlds may
   * carry a surface port at all. Raising it would move ports across every
   * seed in the galaxy, which is the one thing this project does not do.
   *
   * Frozen is also the SAFE direction. The number asks "is there a ship
   * that can leave this pad?", so a real ship that is stronger than the
   * reference only means a few heavy worlds go without a port they could
   * in fact support. A reference stronger than the real ship would strand
   * someone on a rock, and that is the drift worth fearing — there is a
   * test in ships.test.js that every hull, fully laden, clears it. */
  var SHIP_SPEC = {
    dryMass: 42,           // tonnes
    thrustKN: 1800,
    thrusterIsp: 450000,   // seconds — a torch, and it has to be
    thrusterFuel: 16, thrusterCap: 16,
    /* Matched to the Talon in combat.js, which is the same ship: a third
     * more tank, for the reason written out there. MAX_SURFACE_G below is
     * derived from this laden mass, so raising it lowers the heaviest world
     * that may carry a surface port by 5.8% — a real change to where ports
     * go, and part of the same epoch bump the galaxy's new size already
     * forces. */
    fuel: 37, fuelCap: 37,
    cargoCap: 64,
    /* THE HARD START'S PURSE, and the one place it is written: start.js
     * (classicCredits, the HARD row, the after-lessons profit), sim.js
     * (newShip) and the tests all read it from here. 3,200 until
     * 2026-11-04; the economy retune took Halloway's first run from 3,338
     * cr median to 1,265, because a first hold is ROI-bound — 3,200 buys a
     * few tonnes of the best good, so a narrower return lands on it in full.
     * Astra chose a bigger purse AND a gentler near-supply rule for cheap
     * goods (economy.js NEAR_HI). Measured on the tutorial's 39 openings
     * (tools/measure-economy.cjs tutorial, ECO_PURSE), with the ramp in:
     * 5,000 -> 2,133 median, 6,000 -> 2,675, 7,000 -> 2,940, 8,000 -> 3,350.
     * 7,000 is back near the old ~3,000, and Hard is still the poorest
     * start by worth at list: 45k, against Normal's 71k and Easy's 139k
     * (start.js rule 2, which this does not touch). */
    credits: 7000
  };
  var LIFT_MARGIN = 1.15;

  function ladenMass(spec) {
    return spec.dryMass + spec.fuelCap + spec.thrusterCap + spec.cargoCap;
  }
  /* The heaviest world a full ship can leave, in m/s^2. */
  var MAX_SURFACE_G = (SHIP_SPEC.thrustKN / ladenMass(SHIP_SPEC)) / LIFT_MARGIN;

  /* Twilight worlds — see the planet loop in generateSystem. Tides lock a
   * solid world inside TIDAL_LOCK_AU × (star mass in suns)^⅓; a little
   * under one solid world in fourteen outside that is knocked on its side. */
  var TIDAL_LOCK_AU = 0.45;
  var TIPPED_CHANCE = 0.07;
  /* How far inside the habitable zone a locked world's ring can still be
   * temperate, as a fraction of its inner edge (insolation ∝ 1/a², so
   * 0.80 is about 1.6× the sunlight the zone's own edge gets — the
   * nightside dumps the rest). 0.55 was tried first: physically
   * defensible, but it made a desert ring in more than half of all
   * systems and lifted the whole galaxy's development with it. */
  var TWILIGHT_INNER = 0.80;
  /* How far a ring world's pads sit toward the dayside of the exact
   * terminator, in radians of longitude (~8.6°: the star 8.6° up). */
  var TWILIGHT_PAD_SUNWARD = 0.15;

  /* Surface gravity of a body, in m/s^2. mu is km^3/s^2 and radius is km,
   * so mu/r^2 comes out in km/s^2 and wants a factor of a thousand. */
  function surfaceGravity(body) {
    var mu = body.mu !== undefined ? body.mu : V.G * body.mass;
    return (mu / (body.radius * body.radius)) * 1000;
  }

  var AU = 1.495978707e8;      // km
  var M_SUN = 1.98892e30;      // kg
  var M_EARTH = 5.9722e24;     // kg
  var R_SUN = 696340;          // km
  var DEG = Math.PI / 180;

  /* Spectral classes, weighted toward the small dim stars that actually
   * dominate the galaxy. mass in solar masses, temp in K. */
  var STAR_CLASSES = [
    { cls: 'M', w: 40, mass: [0.20, 0.50], temp: [2800, 3700], color: '#ff7a52' },
    { cls: 'K', w: 24, mass: [0.55, 0.85], temp: [3900, 5200], color: '#ffb26b' },
    { cls: 'G', w: 18, mass: [0.90, 1.10], temp: [5300, 5900], color: '#fff3c4' },
    { cls: 'F', w: 12, mass: [1.10, 1.55], temp: [6100, 7200], color: '#ffffff' },
    { cls: 'A', w: 6,  mass: [1.70, 2.40], temp: [7600, 9800], color: '#cfe0ff' }
  ];

  var PLANET_TYPES = {
    molten:   { density: 5400, color: '#c4553a', albedo: 0.08, name: 'Molten' },
    rocky:    { density: 5200, color: '#9a8f82', albedo: 0.14, name: 'Rocky' },
    desert:   { density: 4900, color: '#c9a06a', albedo: 0.28, name: 'Desert' },
    terran:   { density: 5500, color: '#5b8f6f', albedo: 0.30, name: 'Terran' },
    ocean:    { density: 5000, color: '#3f7fa8', albedo: 0.32, name: 'Ocean' },
    tundra:   { density: 4600, color: '#8fa3ac', albedo: 0.45, name: 'Tundra' },
    iceball:  { density: 2200, color: '#d7e6ee', albedo: 0.60, name: 'Ice' },
    iceGiant: { density: 1600, color: '#6fb6c9', albedo: 0.48, name: 'Ice giant' },
    gasGiant: { density: 1300, color: '#d9b48a', albedo: 0.50, name: 'Gas giant' }
  };

  /* Atmospheres, per world type.
   *
   *   rho0        surface density, kg/m^3 (Earth is 1.225, Mars about 0.020)
   *   scaleHeight km — the altitude over which density falls by 1/e
   *   cloud       0..1, how much of the sky is opaque weather
   *
   * An exponential atmosphere is a lie with a long history: real ones have
   * temperature structure this ignores completely. It is the right lie here
   * because everything the game asks of an atmosphere — how fast an orbit
   * decays, how hot the nose gets, where the sky stops — depends only on
   * density against altitude, and one exponential gets that right to well
   * inside the accuracy of anything else in the flight model.
   *
   * A null entry is genuine vacuum: no drag, no heating, no limb glow, and
   * no reason to buy a heat shield to land there.
   *
   * `cloud` is stored but not yet drawn. Weather is a rendering problem and
   * the renderer cannot express it today — but the VALUE has to be seeded
   * here with everything else, or the same world grows different clouds in
   * different sessions, which is the one thing this generator must never
   * do. */
  var ATMOSPHERES = {
    molten:   { rho0: 4.20,  scaleHeight: 13.0, cloud: 0.35 },  // thick, hot, opaque
    rocky:    null,                                             // airless
    desert:   { rho0: 0.022, scaleHeight: 11.2, cloud: 0.08 },  // Mars-thin
    terran:   { rho0: 1.225, scaleHeight: 8.5,  cloud: 0.55 },
    ocean:    { rho0: 1.310, scaleHeight: 8.8,  cloud: 0.72 },  // wet worlds are cloudy
    tundra:   { rho0: 0.680, scaleHeight: 9.6,  cloud: 0.40 },
    iceball:  { rho0: 0.004, scaleHeight: 7.0,  cloud: 0.02 },  // barely there
    iceGiant: { rho0: 0.450, scaleHeight: 27.0, cloud: 0.65 },
    gasGiant: { rho0: 1.050, scaleHeight: 41.0, cloud: 0.85 }
  };

  /* Above this many scale heights the density is under 1e-5 of surface and
   * nothing in the flight model can feel it. Having an explicit ceiling lets
   * every consumer early-out on one cheap comparison instead of evaluating
   * an exponential that was always going to return roughly zero. */
  var ATMO_SCALE_HEIGHTS = 12;

  /* A big moon's thin envelope. Low density over a tall scale height,
   * because a small body's weak gravity spreads what little air it has out
   * a long way — which is why it bites on a fast entry and does nothing at
   * all to a parked orbit. */
  function traceAtmosphere(rng) {
    var sh = rng.range(14, 24);
    return {
      rho0: rng.range(0.05, 0.35),
      scaleHeight: sh,
      top: sh * ATMO_SCALE_HEIGHTS,
      cloud: rng.range(0.10, 0.50)
    };
  }

  function makeAtmosphere(type, rng) {
    var def = ATMOSPHERES[type];
    if (!def) return null;
    /* Vary it per world, but keep the type recognisable: a terran world is
     * always breathable-thick, never accidentally a gas giant. */
    var rho0 = def.rho0 * rng.range(0.65, 1.55);
    var sh = def.scaleHeight * rng.range(0.85, 1.20);
    return {
      rho0: rho0,
      scaleHeight: sh,
      top: sh * ATMO_SCALE_HEIGHTS,
      cloud: Math.max(0, Math.min(1, def.cloud * rng.range(0.6, 1.4)))
    };
  }

  /* ---- what a spectrograph actually sees ---------------------------------
   * `ATMOSPHERES` above is a rendering/flight-model parameter set — density,
   * scale height, cloud fraction — and always was; it has no chemistry in
   * it. This is the chemistry, purely descriptive, and it exists because a
   * real spectrograph pointed at a world during transit reads absorption
   * lines and gets composition back, not "type: terran". A player looking
   * at a star from clear across the system is entitled to this even for a
   * planet nobody has ever landed on — it is genuinely remote-observable,
   * unlike a government or a port list, which are not.
   *
   * A couple of phrasings per type for texture, seeded per planet so the
   * same world always reads the same way twice. */
  var ATMO_COMPOSITION = {
    molten:   ['sulfur dioxide and ash, superheated',
               'volcanic outgassing — sulfur and chlorine, no free oxygen'],
    rocky:    ['none — hard vacuum'],
    desert:   ['thin carbon dioxide, trace argon',
               'a thin CO2 haze, bone dry'],
    terran:   ['nitrogen/oxygen — breathable',
               'nitrogen/oxygen, humid — breathable'],
    ocean:    ['nitrogen/oxygen, saturated with water vapour — breathable',
               'nitrogen/oxygen over a world-ocean — breathable'],
    tundra:   ['thin nitrogen/carbon dioxide — cold, marginal',
               'nitrogen, with CO2 frozen out at the poles — marginal'],
    iceball:  ['trace nitrogen, near-vacuum',
               'a whisper of methane over ice — effectively none'],
    iceGiant: ['hydrogen/helium/methane — the blue is the methane',
               'hydrogen/helium, ammonia clouds further down'],
    gasGiant: ['hydrogen/helium — no surface to stand on and breathe it',
               'hydrogen/helium with trace hydrocarbons, storms the size of worlds']
  };
  function atmosphereComposition(type, rng) {
    var opts = ATMO_COMPOSITION[type];
    return opts ? rng.pick(opts) : 'none — hard vacuum';
  }

  var SYL_A = ['ka', 've', 'thal', 'or', 'sy', 'mir', 'dra', 'ael', 'no', 'zu',
               'per', 'lin', 'gor', 'ta', 'ish', 'bel', 'cy', 'rho', 'un', 'sef'];
  var SYL_B = ['ran', 'dor', 'is', 'aq', 'ven', 'tar', 'eth', 'ul', 'ora', 'ynx',
               'ame', 'ost', 'ira', 'uun', 'ex', 'olm', 'ade', 'ysh'];
  var STATION_PRE = ['Anchor', 'Waypoint', 'Halden', 'Keel', 'Lantern', 'Meridian',
                     'Coldwater', 'Tessellate', 'Pilgrim', 'Longshore', 'Ferrier',
                     'Kestrel', 'Aubade', 'Threshold', 'Quiet', 'Marrow'];
  var STATION_SUF = ['Station', 'Depot', 'Yard', 'Platform', 'Relay', 'Dock',
                     'Terminal', 'Post', 'Array'];

  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
               'XI', 'XII', 'XIII', 'XIV'];
  var LETTERS = 'abcdefghijklmnop';

  function weightedPick(rng, list) {
    var total = 0, i;
    for (i = 0; i < list.length; i++) total += list[i].w;
    var roll = rng.next() * total;
    for (i = 0; i < list.length; i++) {
      roll -= list[i].w;
      if (roll <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  function makeName(rng) {
    var n = rng.pick(SYL_A) + rng.pick(SYL_B);
    if (rng.chance(0.3)) n += rng.pick(['a', 'is', 'or', 'ai', 'en']);
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  /* A POWER'S NAME IS TWO SYLLABLES. Astra, 2026-10-14: "more simple names
   * for the factions, two syllables for the name, two for the 'empire'."
   *
   * makeName can run to four ("Kaoraen"), so the factions get their own:
   * one one-syllable piece from each list, and never a vowel meeting a
   * vowel at the join, where two syllables run together into one ("Ka" +
   * "ul" is "Kaul"). No ending is added.
   *
   * IT SPENDS EXACTLY THE DRAWS makeName DID. Every later pick on the same
   * stream — the stem, the capital, whatever comes after — must land where
   * it always landed, or renaming the powers would quietly reshape the
   * galaxy behind them. So: one draw for each piece (the same `pick`, on a
   * shorter list), one for the ending chance, and one more for the ending
   * itself whenever that chance would have fired, thrown away. */
  var FAC_A = ['ka', 've', 'thal', 'or', 'sy', 'mir', 'dra', 'no', 'zu', 'per',
               'lin', 'gor', 'ta', 'ish', 'bel', 'cy', 'rho', 'un', 'sef', 'vor'];
  var FAC_B_AFTER_VOWEL = ['ran', 'dor', 'ven', 'tar', 'lis', 'mek', 'dun', 'sar',
                           'tos', 'rin', 'gal', 'zor', 'vel', 'thun', 'kar', 'nos',
                           'rath', 'dis'];
  var FAC_B_AFTER_CONS  = ['is', 'aq', 'eth', 'ul', 'ost', 'ex', 'olm', 'ysh',
                           'ar', 'en', 'ok', 'os', 'un', 'ath', 'ir', 'ek',
                           'or', 'ax'];
  function isVowel(ch) { return 'aeiouy'.indexOf(ch) >= 0; }
  function makeFactionName(rng) {
    var a = rng.pick(FAC_A);
    var b = rng.pick(isVowel(a.charAt(a.length - 1)) ? FAC_B_AFTER_VOWEL : FAC_B_AFTER_CONS);
    if (rng.chance(0.3)) rng.pick(['a', 'is', 'or', 'ai', 'en']);   // spent, not used
    var n = a + b;
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  // Radius in km from mass (kg) and density (kg/m^3).
  function radiusFromMass(massKg, density) {
    var volumeM3 = massKg / density;
    var radiusM = Math.pow(3 * volumeM3 / (4 * Math.PI), 1 / 3);
    return radiusM / 1000;
  }

  function hillRadius(bodyMass, parentMass, a, e) {
    return a * (1 - e) * Math.pow(bodyMass / (3 * parentMass), 1 / 3);
  }

  /* Planet type from where it sits, judged by INSOLATION (how much starlight
   * it actually receives, in Earth units) rather than by raw distance. A
   * planet 0.1 AU from a dim red dwarf and one 1 AU from a bright F star are
   * comparably warm; keying off distance alone made every system's innermost
   * world a lava planet, which is neither varied nor true. */
  /* WARMTH BANDS inside the zone (stars stage 2, 2026-11-03). The zone used
   * to be one flat pick — terran, terran, ocean, desert, tundra — whether a
   * world sat in Venus's sunlight or Mars's. So a habitable world was as
   * likely to be a cold edge-of-zone one as an Earth, and the median
   * habitable world got 0.77 of Earth's light. Now the pick leans on the
   * light: a warm world (S ≥ 0.65) is wet more often than not, a cool one
   * (under 0.45) is mostly tundra. Each list is still ONE pick off the
   * planet's own prng, so every draw after it lands where it always did.
   * Thresholds from the variant-C sweep (1,800 systems); see
   * test/habitable.test.js for what they produce. */
  var HZ_WARM = 0.65, HZ_COOL = 0.45;
  var HZ_PICK_WARM = ['terran', 'terran', 'ocean', 'ocean', 'desert'];
  var HZ_PICK_MILD = ['terran', 'ocean', 'tundra', 'desert'];
  var HZ_PICK_COOL = ['tundra', 'tundra', 'terran', 'desert'];
  var HZ_PICK_LEGACY = ['terran', 'terran', 'ocean', 'desert', 'tundra'];

  function classify(aAU, frostAU, hzInner, hzOuter, insol, rng, legacy) {
    if (aAU > frostAU * 1.15) {
      // Beyond the frost line, a planet can hold onto its volatiles.
      if (rng.chance(0.55)) return 'gasGiant';
      if (rng.chance(0.6)) return 'iceGiant';
      return 'iceball';
    }
    if (insol > 6) return 'molten';              // >6x Earth's sunlight
    if (aAU >= hzInner && aAU <= hzOuter) {
      if (legacy) return rng.pick(HZ_PICK_LEGACY);
      return rng.pick(insol >= HZ_WARM ? HZ_PICK_WARM
                    : insol >= HZ_COOL ? HZ_PICK_MILD : HZ_PICK_COOL);
    }
    if (aAU < hzInner) {
      return insol > 2.5
        ? rng.pick(['rocky', 'desert', 'molten', 'desert'])
        : rng.pick(['rocky', 'rocky', 'desert', 'tundra']);
    }
    return rng.pick(['tundra', 'iceball', 'rocky']);
  }

  /* THE WARM CHAIN (stars stage 2, 2026-11-03).
   *
   * The old orbits started anywhere from 0.22 to 0.55·√L and multiplied by
   * 1.30–1.75 each step, so where the zone fell between them was luck: the
   * zone spans a ratio of 2.36, about two of those steps, and most systems
   * dropped one world in it, often near an edge. Measured over 40 kawartha
   * systems, only 12% had two warm (S ≥ 0.6) habitable worlds, and the
   * median habitable world got 0.77 of Earth's light — the cold side.
   *
   * Now the zone is built from the middle. One world, the ANCHOR, sits at
   * S₀ ~ log-uniform(0.80, 1.35) Earth units, a = √(L/S₀). From it the
   * chain goes inward 1–3 steps and outward for as long as the last world
   * is still inside the zone, at a compact ratio U(r_min, r_min + 0.18);
   * past the zone's outer edge the old, looser spacing takes over at
   * U(1.35, 1.80) until the drawn count is reached. Compact chains of
   * temperate worlds are what the real red-dwarf systems look like
   * (TRAPPIST-1 runs ratios of 1.2–1.5), and what makes a settled system
   * feel settled: neighbours.
   *
   * r_min is what keeps the chain stable, not taste. Two worlds of mass m
   * round a star M have a mutual Hill radius of ∛(2m/3M) times their
   * distance; spacings under ~8–9 of those go unstable over a system's
   * life. So r_min = 1 + 8.8·∛(2·m_max/3M★), m_max = 4.2 M⊕ — the
   * heaviest solid world the mass draw below can produce (logRange(0.06,
   * 4.2)); giants never fall inside the zone, since they need the frost
   * line. That comes to ~1.31 at 0.2 M☉ and ~1.23 at 0.5 M☉, floored at
   * 1.20 — the non-crossing limit at e ≤ 0.09 (1.09/0.91 = 1.198) — for G
   * and up. Real masses are far below m_max, so measured pairs sit well
   * above 8.5 (see test/habitable.test.js).
   *
   * THE COUNT. The drawn 6–12 is still the target, but the zone is never
   * cut short: if the chain needs more worlds than were drawn, it gets
   * them. That lifts a 6 to 7 or 8 in a few systems; the cap is the
   * fourteen numerals there are names for. Every draw is on
   * 'planet-orbits', the stream the orbits always came from, in a fixed
   * order: count, S₀, inward steps, inward ratios, outward ratios. */
  var CHAIN_HILL = 8.8;
  var CHAIN_M_MAX = 4.2;          // M⊕, the top of the solid-world mass draw
  var CHAIN_FLOOR = 1.20;
  var CHAIN_SPREAD = 0.18;
  var MAX_PLANETS = 14;           // ROMAN's length

  function chainRatioMin(massSol) {
    var mMax = CHAIN_M_MAX * M_EARTH / M_SUN;
    return Math.max(CHAIN_FLOOR, 1 + CHAIN_HILL * Math.cbrt(2 * mMax / (3 * massSol)));
  }

  function warmChainAxes(pr, count, luminosity, massSol, hzOuterAU) {
    var rMin = chainRatioMin(massSol);
    var s0 = pr.logRange(0.80, 1.35);
    var anchor = Math.sqrt(luminosity / s0);       // AU
    var nIn = pr.int(1, 3);
    var axes = [anchor];
    var a = anchor;
    for (var k = 0; k < nIn; k++) {
      a /= pr.range(rMin, rMin + CHAIN_SPREAD);
      axes.unshift(a);
    }
    a = anchor;
    while (axes.length < MAX_PLANETS) {
      var inZone = a <= hzOuterAU;
      if (!inZone && axes.length >= count) break;
      a *= inZone ? pr.range(rMin, rMin + CHAIN_SPREAD) : pr.range(1.35, 1.80);
      axes.push(a);
    }
    for (var i = 0; i < axes.length; i++) axes[i] *= AU;
    return axes;
  }

  /* Just the star, for a fraction of the cost of the whole system.
   *
   * A galaxy map needs a name, a class and a colour for a hundred and fifty
   * stars at once, and generating a hundred and fifty complete planetary
   * systems to print a hundred and fifty labels would be absurd. This draws
   * from the SAME 'star' substream in the SAME order as generateSystem, so
   * the preview and the real thing can never disagree — which they would,
   * silently and permanently, if this were a second implementation. */
  function starPreview(seed) {
    var sr = new RNG(seed).fork('star');
    var exo = exoticKind(seed);
    if (exo) return exoticPreview(seed, sr, exo);
    var klass = weightedPick(sr, STAR_CLASSES);
    var massSol = sr.range(klass.mass[0], klass.mass[1]);
    var name = makeName(sr);
    var temp = Math.round(sr.range(klass.temp[0], klass.temp[1]));
    return withVariant(seed, {
      seed: seed, name: name, cls: klass.cls, color: klass.color,
      massSol: massSol, mass: massSol * M_SUN,
      luminosity: Math.pow(massSol, 3.5),
      radius: R_SUN * Math.pow(massSol, 0.8),
      temp: temp,
      exotic: null,
      metallicity: metallicityOf(seed, null)
    });
  }

  /* ---- THE STRANGER SUNS (2026-12-17) ------------------------------------
   * Astra: "a more normal distribution of star types, with some of the more
   * exotic ones more available than they are in our own galaxy". She chose
   * to ADD them and keep every map: no star that exists in any seed changes
   * class, so no system, port or save moves. galaxy.js appends them after
   * every other pass (appendExotics), and the kind rides in the seed itself
   * - '<root>:<id>#xs:<kind>' - because half the callers of generateSystem
   * hand it a seed and nothing else, and a kind passed any other way would
   * be honoured on one path and silently dropped on another. A root seed
   * typed into the URL can never carry the tag by accident unless it has a
   * '#xs:' in it, and then it has asked for one.
   *
   * The mix is deliberately richer than the sky's. Real stars: about 6% of
   * them white dwarfs, 1% giants, 0.1% B, neutron stars barely seen at all.
   * Here, in the appended one-in-nine: 45 / 30 / 18 / 7, so on a 450-star
   * map a white dwarf or a giant turns up every few jumps and a pulsar is a
   * thing a career finds a handful of, not one it reads about.
   *
   *   wd     WHITE DWARF   a dead sun's core: Earth-sized, hot, dim. Its
   *                        warm worlds huddle in at a few hundredths of an
   *                        AU. Old, so metal-poor.
   *   giant  RED GIANT     a sun that has run out of core hydrogen and
   *                        swelled to tens of solar radii. Bright and cool;
   *                        the warm zone stands out where the ice giants
   *                        used to be. Old, metal-poor.
   *   B      BLUE B STAR   hot, massive, young and short-lived. Wide warm
   *                        zone, ferocious corona. Young, so metal-rich.
   *   ns     NEUTRON STAR  a pulsar: twelve kilometres across, a million K,
   *                        and a wind that strips every world it can reach
   *                        (main.js / sim.js pulsarFlux). What made it
   *                        scattered r-process metal through the system it
   *                        left: the richest ground in the galaxy, and the
   *                        least forgiving.
   *
   * Luminosity for the remnants and the giant is the blackbody's, R^2 T^4 in
   * solar units, not the main-sequence M^3.5, which would make a 0.6 M_sun
   * white dwarf a K star. Draw for draw the 'star' fork takes the same four
   * as a main-sequence star (class roll, mass, name, temperature), plus a
   * radius roll after them that only an exotic makes. */
  var EXOTIC_TAG = '#xs:';
  var EXOTIC_KINDS = {
    /* 0.50-0.85: the bulk of real white dwarfs (the mass distribution peaks
     * at 0.6). The heavy tail was cut because a 1.1 M_sun dwarf implies a
     * 6.5 M_sun progenitor, whose surviving worlds stood out to 2,665 AU
     * (remnantAxes, measured). */
    wd:    { cls: 'D',  label: 'white dwarf',  mass: [0.50, 0.85], temp: [6000, 28000],   color: '#e4ecff' },
    giant: { cls: 'K III', label: 'red giant', mass: [1.00, 2.50], temp: [3500, 4800],    color: '#ff9a5c', radiusSol: [10, 45] },
    B:     { cls: 'B',  label: 'blue B star',  mass: [2.60, 7.00], temp: [10500, 22000],  color: '#a9c6ff' },
    ns:    { cls: 'NS', label: 'neutron star', mass: [1.20, 2.00], temp: [250000, 700000], color: '#d6ecff', radiusKm: [11, 13] }
  };
  var EXOTIC_ORDER = ['wd', 'giant', 'B', 'ns'];
  var EXOTIC_SHARE = { wd: 45, giant: 30, B: 18, ns: 7 };
  /* THE MAGNETAR (2026-12-16, stellar.js): Astra, "we still need
   * magnetars". A neutron star whose field, not its spin, runs it: hard
   * X-ray and gamma across the whole system, and field loops that snap and
   * throw storms at a third of light speed. A kind of its own, but NOT in
   * EXOTIC_ORDER or EXOTIC_SHARE: those drive the share roll that decided
   * every stranger sun already in a released galaxy, and adding a fifth
   * bucket would turn some of them into something else. Magnetars come
   * from their own pass instead (galaxy.js appendMagnetars), a fixed few a
   * map, after all of these. Hot enough that R^2 T^4 is tens to hundreds of
   * suns - all of it X-ray, none of it warmth (stellar.js reads the band
   * shares off the temperature, so the glare is nil and the HZ empty). */
  EXOTIC_KINDS.mag = { cls: 'NS', label: 'magnetar', mass: [1.30, 2.00], temp: [3500000, 6500000], color: '#c9b8ff', radiusKm: [11, 13] };
  var MAGNETAR_NOTE = 'Nobody holds this system, and nobody could. A magnetar: hard X-ray and gamma ' +
    'everywhere in it, and storms at a third of light speed. The supernova debris far out is ' +
    'rich in rare metals and fissiles. Fly it filtered, shielded, and from the outside in.';
  function exoticKind(seed) {
    var s = String(seed || ''), i = s.lastIndexOf(EXOTIC_TAG);
    if (i < 0) return null;
    var k = s.slice(i + EXOTIC_TAG.length);
    return EXOTIC_KINDS[k] ? k : null;
  }
  function exoticSeed(base, kind) { return base + EXOTIC_TAG + kind; }
  function exoticPreview(seed, sr, kind) {
    var E = EXOTIC_KINDS[kind];
    sr.next();                                       // the class roll's place
    var massSol = sr.range(E.mass[0], E.mass[1]);
    var name = makeName(sr);
    var temp = Math.round(sr.range(E.temp[0], E.temp[1]));
    var shape = sr.next();
    var rSol;
    if (kind === 'wd') rSol = 0.0126 * Math.pow(massSol / 0.6, -1 / 3);   // mass-radius, cold degenerate
    else if (kind === 'giant') rSol = E.radiusSol[0] * Math.pow(E.radiusSol[1] / E.radiusSol[0], shape);
    else if (kind === 'ns' || kind === 'mag') rSol = (E.radiusKm[0] + (E.radiusKm[1] - E.radiusKm[0]) * shape) / R_SUN;
    else rSol = Math.pow(massSol, 0.8);
    var tq = temp / 5778;
    var lum = kind === 'B' ? Math.pow(massSol, 3.5) : rSol * rSol * tq * tq * tq * tq;
    var cls = E.cls;
    if (kind === 'giant') cls = temp >= 3900 ? 'K III' : 'M III';
    return withVariant(seed, {
      seed: seed, name: name, cls: cls, color: E.color,
      massSol: massSol, mass: massSol * M_SUN,
      luminosity: lum, radius: R_SUN * rSol, temp: temp,
      exotic: kind, exoticLabel: E.label,
      metallicity: metallicityOf(seed, kind)
    });
  }

  /* WHERE AN OLD SUN'S WORLDS ARE (2026-12-17). A giant and a white dwarf
   * kept the orbits their star gave them when it was young. Building the
   * chain on today's light, as every other star does, drew a giant's system
   * as an ordinary one scaled out to hundreds of AU and packed a white dwarf
   * with warm worlds at a hundredth of an AU (tools/diag-exotics.js: 3.6 a
   * system, more than any red dwarf). So the chain is laid out for the
   * PROGENITOR's light, and then:
   *   GIANT: whatever its swollen photosphere has reached is gone (closer
   *     than ENGULF_GIANT star radii); the warm zone has moved out over
   *     worlds that formed cold. Same mass, so the progenitor is M^3.5.
   *   WHITE DWARF: the progenitor was heavier (initial-final mass relation,
   *     M_f = 0.109 M_i + 0.394, Cummings et al. 2018, near enough), and as
   *     an asymptotic-branch giant it swallowed everything inside 0.6 of its
   *     old warm zone's inner edge - the one to two AU a sun-like star's
   *     envelope and tides reach. What
   *     survives is cold and far out. A dead sun's system is a graveyard.
   * Classify still reads today's light, so a giant's inner survivors bake.
   * No new draws: the same warmChainAxes, fed a different luminosity, and a
   * filter. At least three worlds are kept, stepped outward if the filter
   * left fewer, so no system is empty. */
  var ENGULF_GIANT = 3.0, ENGULF_WD_HZ = 0.6, REMNANT_MIN_WORLDS = 3;
  function progenitorMassSol(pre) {
    if (pre.exotic === 'wd') return Math.max(0.9, (pre.massSol - 0.394) / 0.109);
    return pre.massSol;
  }
  function remnantAxes(pr, count, pre) {
    var mI = progenitorMassSol(pre), lI = Math.pow(mI, 3.5);
    var axes = warmChainAxes(pr, count, lI, mI, 1.77 * Math.sqrt(lI));
    var gone = pre.exotic === 'giant' ? ENGULF_GIANT * pre.radius
                                      : ENGULF_WD_HZ * Math.sqrt(lI) * AU;
    var kept = axes.filter(function (a) { return a > gone; });
    var a = kept.length ? kept[kept.length - 1] : gone * 1.4;
    while (kept.length < REMNANT_MIN_WORLDS) { a *= 1.55; kept.push(a); }
    return kept;
  }

  /* ---- METALLICITY (2026-12-17) ------------------------------------------
   * [Fe/H], in dex: log10 of the star's iron-to-hydrogen ratio against the
   * Sun's. Astra: "that metallicity can tell a player exactly how rich the
   * ore and of what type they might find at the star system's planetary
   * objects." A system forms out of the same cloud as its star, so the
   * star's spectrum is a reading of the ground on every world round it -
   * from a light-year away, before you have flown there.
   *
   * Its own fork, 'metallicity', so no star, planet or port anywhere moved.
   * Seed only, no position, for the same reason the exotic kind rides in
   * the seed: there must be one answer wherever it is asked, and the mining
   * code asks a belt with no system in hand (mining.js chunkOf).
   *
   * The spread is the solar neighbourhood's, sigma about 0.2 dex. Old stars
   * (white dwarfs, giants) lean poor; young ones (B) lean rich; a neutron
   * star's own supernova enriched what it left behind. Survey.metalFactor is
   * what it does to the ground. */
  var FEH_BIAS = { wd: -0.25, giant: -0.15, B: 0.15, ns: 0.20, mag: 0.25 };
  var FEH_SIGMA = 0.20, FEH_MIN = -1.0, FEH_MAX = 0.6;
  function stampMetallicity(sys, pre) {
    sys.metallicity = pre.metallicity;
    if (pre.exotic) sys.exotic = pre.exotic;
    (sys.belts || []).forEach(function (b) { b.metallicity = pre.metallicity; b.exotic = pre.exotic || null; });
    (sys.bodies || []).forEach(function (b) {
      if (b.ring) { b.ring.metallicity = pre.metallicity; b.ring.exotic = pre.exotic || null; }
    });
  }
  function metallicityOf(seed, kind) {
    var mr = new RNG(seed).fork('metallicity');
    var f = mr.gauss(FEH_BIAS[kind] || 0, FEH_SIGMA);
    f = Math.max(FEH_MIN, Math.min(FEH_MAX, f));
    return (Math.round(f * 100) / 100) || 0;     // never -0, which prints as "-0.00"
  }

  /* ---- THE ODDER SUNS (2026-12-22) ---------------------------------------
   * Astra picked five stars from the star test page to be generated in the
   * game: the Ap star, the subgiant, the old halo star, the polluted white
   * dwarf and the magnetic white dwarf. Each is a rarer VERSION of a star
   * the game already makes, not a new system, so the galaxy keeps its size
   * and nothing about polities or trade needs rebalancing. The draw is its
   * own fork, 'variant', taken after everything else, so no star, world,
   * name or port that exists in any seed moves. The mix is richer than the
   * sky's, as the stranger suns' is:
   *
   *   Ap        AP STAR             one A star in five (about one in ten in
   *                                 the sky). A strong fossil field frozen in
   *                                 since birth, 300 to 30,000 gauss, tilted
   *                                 to the spin; slow rotation; strontium,
   *                                 chromium and europium piled up in spots
   *                                 on the surface by that field.
   *   subgiant  SUBGIANT            one F or G star in eight: hydrogen gone
   *                                 from the core, just starting to swell on
   *                                 its way to being a giant. It keeps the
   *                                 size, temperature and light the galaxy
   *                                 already gave it: a real subgiant would be
   *                                 bigger and brighter, but that would move
   *                                 the climate, and so the ports, of worlds
   *                                 that exist, and trip the universe pin
   *                                 (test/universe-pin.test.js). Its close-up
   *                                 is just past the main sequence.
   *   halo      OLD HALO STAR       one G, K or M star in thirty-three: a
   *                                 visitor from the galaxy's old halo, ten
   *                                 billion years and more, [Fe/H] -1.2 to
   *                                 -2.6. Its ground is poor in metals, which
   *                                 is what the survey reads off it.
   *   polluted  POLLUTED WD         three white dwarfs in ten: metal lines
   *                                 in a hydrogen atmosphere, which can only
   *                                 mean it is swallowing rocky debris now.
   *   magwd     MAGNETIC WD         three in twenty: a field of 1 to 300
   *                                 megagauss, every line Zeeman-split.
   *
   * Only stars that have something to say carry `variant`; every other star
   * is the same object it was, key for key. */
  var VARIANTS = [
    { key: 'Ap',       label: 'Ap star',              of: { A: 1 },             share: 0.20 },
    { key: 'subgiant', label: 'subgiant',             of: { F: 1, G: 1 },       share: 0.125 },
    { key: 'halo',     label: 'old halo star',        of: { G: 1, K: 1, M: 1 }, share: 0.03 },
    { key: 'polluted', label: 'polluted white dwarf', of: { wd: 1 },            share: 0.30 },
    { key: 'magwd',    label: 'magnetic white dwarf', of: { wd: 1 },            share: 0.15 }
  ];
  var VARIANT_NOTES = {
    Ap: 'An Ap star: a fossil magnetic field frozen in since it formed, strong enough to pile strontium, ' +
        'chromium and europium into patches on its surface. It turns slowly.',
    subgiant: 'A subgiant: the hydrogen in its core is spent and it is swelling toward being a giant.',
    halo: 'An old halo star, ten billion years and more, from before the galaxy had made much metal. ' +
          'The ground round it is poor.',
    polluted: 'A polluted white dwarf: metal lines in its hydrogen atmosphere. Something rocky is falling ' +
              'into it right now.',
    magwd: 'A magnetic white dwarf: a field of millions of gauss, every line in its spectrum split in three.'
  };
  function variantFor(seed, pre) {
    var key = pre.exotic || pre.cls;
    var vr = new RNG(seed).fork('variant');
    var u = vr.next(), cum = 0, V = null;
    for (var i = 0; i < VARIANTS.length; i++) {
      if (!VARIANTS[i].of[key]) continue;
      cum += VARIANTS[i].share;
      if (u < cum) { V = VARIANTS[i]; break; }
    }
    if (!V) return null;
    var out = { key: V.key, label: V.label, data: {} };
    /* the spectral class a chart prints for it */
    out.cls = V.key === 'Ap' ? 'Ap,' : V.key === 'subgiant' ? pre.cls + ' IV' : V.key === 'halo' ? 'sd' + pre.cls
            : V.key === 'polluted' ? 'DAZ' : 'DAH';
    if (V.key === 'Ap') out.label = 'magnetic';
    if (V.key === 'Ap' || V.key === 'magwd') {
      out.data.fieldG = V.key === 'Ap' ? Math.round(300 * Math.pow(100, vr.next())) : Math.round(Math.pow(10, 6 + 2.5 * vr.next()));
      out.data.tilt = Math.round((15 + 75 * vr.next()) * 10) / 10;   // degrees from the spin axis
      out.data.az = Math.round(360 * vr.next());
    } else if (V.key === 'subgiant') {
      out.data.past = Math.round((0.005 + 0.035 * vr.next()) * 1000) / 1000;   // how far past the main sequence, of its lifetime
    } else if (V.key === 'halo') {
      out.data.feh = Math.round((-1.2 - 1.4 * vr.next()) * 100) / 100;
      out.data.ageGyr = Math.round((10 + 3 * vr.next()) * 10) / 10;
    }
    return out;
  }
  /* Tests switch the odder suns off to prove that, with them on, nothing
   * but the star itself changed (test/starvariants.test.js). */
  var variantsOn = true;
  function setVariants(on) { variantsOn = !!on; }
  function withVariant(seed, pre) {
    var v = variantsOn ? variantFor(seed, pre) : null;
    if (!v) return pre;
    pre.variant = v.key; pre.variantLabel = v.label; pre.variantCls = v.cls; pre.variantData = v.data;
    if (v.key === 'halo') {
      pre.metallicity = v.data.feh;
    }
    return pre;
  }
  /* Put a preview's variant on a star body: generateSystem, the galaxy map
   * and the binary builder all call this, so none can drop it. */
  function stampVariant(star, pre) {
    if (!pre.variant) return star;
    star.variant = pre.variant; star.variantLabel = pre.variantLabel; star.variantCls = pre.variantCls;
    star.variantData = JSON.parse(JSON.stringify(pre.variantData));
    return star;
  }

  /* ---- MORE THAN ONE SUN (stars plan stage 3, 2026-11-20) ----------------
   * Astra, 2026-11-20, asked for both: binary stars, and giants in a warm
   * zone with a moon worth living on. claude/stars-and-systems-plan.md has
   * the real rates (Offner et al. 2023) and the decisions she delegated on
   * 2026-11-02. What is NEW here is the constraint the build kept: NOTHING
   * THAT ALREADY EXISTS MOVES. Measured first (tools/diag-stars3.js, 200
   * systems): a close pair at P >= 7 d fits inside the innermost planet in
   * 128 of them, and a companion far enough out to cut no planet sits at a
   * median of a few tens of AU. So:
   *
   *   CLOSE PAIR (P-type). The star you knew is split into two whose masses
   *   and light SUM to what it was. Every planet orbits the pair exactly as
   *   it orbited the star - same mass inside it, same light on it - so not
   *   one orbit, insolation, type or port changes. The root becomes their
   *   barycentre (still id b0); the stars are b0a and b0b, on override
   *   orbits (barycentricMu) through it. Only where 1.15 a_crit (Holman &
   *   Wiegert 1999) fits inside the innermost planet with P >= 7 d (Martin
   *   et al. 2015); otherwise the draw becomes a distant companion.
   *
   *   DISTANT COMPANION (S-type, the plan's "mid" and "wide" pairs). A
   *   second sun on a relative orbit about the root, no further in than
   *   the Holman-Wiegert S-type limit allows the outermost planet (x0.8).
   *   Its light at the planets is a few thousandths of an Earth: kept OUT of
   *   insolation on purpose (plan 3.3) - it is a light in the sky, not heat.
   *   The draw is the real lognormal; where that would cut a planet it is
   *   pushed out to the limit instead, so the closest companions are
   *   under-counted. Said here so nobody mistakes it for the real rate.
   *
   *   TRIPLE. A close pair (where it fits) and a distant third.
   *
   * Everything comes off a NEW fork, 'multiplicity', so the 'star' stream -
   * name, class, colour - is untouched and the chart keeps every name. The
   * new bodies go at the END of the root's children, after every id, so
   * any loop over sys.bodies meets them last. opts.noMultiples builds the
   * system as it was, for the suite to prove exactly that. */
  var MULT_SHAPES = {      // single, close, distant (mid + wide), triple - in percent
    M: [73.0, 0.6, 21.4, 5.0], K: [60.0, 2.0, 28.0, 10.0], G: [54.0, 3.5, 30.5, 12.0],
    F: [45.0, 4.9, 33.1, 17.0], A: [32.0, 7.7, 35.3, 25.0]
  };
  var CLOSE_A_MAX = { M: 0.08, K: 0.27, G: 0.50, F: 0.80, A: 1.70 };   // AU, plan 3.1
  var SEP_LOG = { M: [1.4, 1.3], K: [1.5, 1.4], G: [1.6, 1.5], F: [1.65, 1.5], A: [1.7, 1.5] };  // log10 AU, sigma dex
  var P_BIN_MIN_D = 7;
  var CIRCUMBINARY_MARGIN = 1.15;
  var S_LIMIT_SAFETY = 0.8;
  var A_OUT_MAX = 3000;    // AU: past this a companion is a bright star, and the cruise drive's problem

  /* Holman & Wiegert 1999. P-type: the innermost stable orbit about a pair,
   * in binary separations (mu = M_B / M). S-type: the outermost stable
   * orbit about one star, in companion separations (mu = M_C / M_total). */
  function aCritP(e, mu) {
    return 1.60 + 5.10 * e - 2.22 * e * e + 4.12 * mu - 4.27 * e * mu - 5.09 * mu * mu + 4.61 * e * e * mu * mu;
  }
  function aCritS(e, mu) {
    return 0.464 - 0.380 * mu - 0.631 * e + 0.586 * mu * e + 0.150 * e * e - 0.198 * mu * e * e;
  }
  function classForMass(m) {
    for (var i = STAR_CLASSES.length - 1; i >= 0; i--) if (m >= STAR_CLASSES[i].mass[0] * 0.98) return STAR_CLASSES[i];
    return STAR_CLASSES[0];
  }
  function starOfMass(massSol, tFrac, lum) {
    var k = classForMass(massSol);
    return { cls: k.cls, color: k.color, massSol: massSol,
             temp: Math.round(k.temp[0] + (k.temp[1] - k.temp[0]) * tFrac),
             luminosity: lum !== undefined ? lum : Math.pow(massSol, 3.5),
             radius: R_SUN * Math.pow(massSol, 0.8) };
  }

  /* The orbits a system would be built on by default, without building it:
   * the same draws on the same fork, in the same order, as generateSystem. */
  function defaultAxesAU(seed, pre) {
    var pr = new RNG(seed).fork('planet-orbits');
    var count = pr.int(6, 12);
    var L = pre.luminosity;
    if (pre.exotic === 'wd' || pre.exotic === 'giant') return remnantAxes(pr, count, pre).map(function (a) { return a / AU; });
    return warmChainAxes(pr, count, L, pre.massSol, 1.77 * Math.sqrt(L)).map(function (a) { return a / AU; });
  }

  function multiplicityOf(seed, pre, axesAU) {
    var mr = new RNG(seed).fork('multiplicity');
    /* Every draw first, in a fixed order, whatever the shape turns out to be. */
    var roll = mr.next() * 100, qClose = mr.range(0.3, 1.0), eBin = mr.range(0, 0.10);
    var pRoll = mr.next(), tFracA = mr.next(), tFracB = mr.next(), binPhase = mr.angle(), binLan = mr.angle();
    var qC = mr.range(0.12, 0.95), sepZ = mr.gauss(0, 1), eOut = mr.range(0, 0.35);
    var incOut = mr.gauss(0, 14) * DEG, lanOut = mr.angle(), argpOut = mr.angle(), m0Out = mr.angle(), tFracC = mr.next();
    var cls = pre.cls, sh = MULT_SHAPES[cls] || MULT_SHAPES.G;
    var shape = roll < sh[0] ? 'single' : roll < sh[0] + sh[1] ? 'close'
              : roll < sh[0] + sh[1] + sh[2] ? 'distant' : 'triple';
    if (shape === 'single' || !axesAU || !axesAU.length) return { shape: 'single' };
    var inner = Math.min.apply(null, axesAU), outer = Math.max.apply(null, axesAU);
    var M = pre.massSol, out = { shape: shape };

    if (shape === 'close' || shape === 'triple') {
      var mu = qClose / (1 + qClose);
      var aMax = Math.min(inner / (CIRCUMBINARY_MARGIN * aCritP(eBin, mu)), CLOSE_A_MAX[cls] || 0.5);
      var pMin = P_BIN_MIN_D / 365.25, aMin = Math.cbrt(M * pMin * pMin);
      if (aMax > aMin) {
        var MA = M / (1 + qClose), MB = M * qClose / (1 + qClose);
        var la = Math.pow(MA, 3.5), lb = Math.pow(MB, 3.5), k = pre.luminosity / (la + lb);
        out.close = {
          aBin: aMin * Math.pow(aMax / aMin, pRoll), e: eBin, phase: binPhase, lan: binLan,
          A: starOfMass(MA, tFracA, la * k), B: starOfMass(MB, tFracB, lb * k)
        };
        /* A keeps the system's own name and class - it is the star the
         * chart always showed, now with a companion pressed against it. */
        out.close.A.cls = pre.cls; out.close.A.color = pre.color; out.close.A.temp = pre.temp;
      } else if (shape === 'close') {
        shape = out.shape = 'distant';          // no room inside: she is a wide pair instead
      } else {
        shape = out.shape = 'distant';
      }
    }
    if (shape === 'distant' || shape === 'triple') {
      var MC = Math.max(0.12, M * qC), muC = MC / (M + MC);
      var aSmin = outer / (S_LIMIT_SAFETY * Math.max(0.05, aCritS(eOut, muC)));
      var sp = SEP_LOG[cls] || SEP_LOG.G;
      var aOut = Math.pow(10, sp[0] + sp[1] * sepZ);
      out.pushedOut = aOut < aSmin;
      aOut = Math.min(A_OUT_MAX, Math.max(aOut, aSmin));
      out.distant = { aOut: aOut, e: eOut, inc: Math.abs(incOut), lan: lanOut, argp: argpOut, m0: m0Out,
                      C: starOfMass(MC, tFracC) };
      if (aOut >= A_OUT_MAX && aSmin > A_OUT_MAX) return { shape: out.close ? 'close' : 'single', close: out.close };
    }
    return out;
  }

  /* The bodies for a multiplicity, put into a system's tree. `star` is the
   * root as generateSystem built it; with a close pair it becomes their
   * barycentre in place (same object, same id), so everything that already
   * holds it - every planet's orbit.parent - is still right. */
  function applyMultiplicity(star, mult, starName) {
    if (!mult || mult.shape === 'single') return [];
    var made = [], letter = 'A';
    if (mult.close) {
      var c = mult.close, A = c.A, B = c.B;
      var MA = A.massSol * M_SUN, MB = B.massSol * M_SUN, Mt = MA + MB;
      var mkStar = function (sid, s, other, a, argp) {
        return {
          id: sid, name: starName + ' ' + letter, kind: 'star', type: s.cls,
          mass: s.massSol * M_SUN, radius: s.radius, color: s.color, temp: s.temp,
          luminosity: s.luminosity, inPair: true,
          orbit: { parent: star.id, a: a, e: c.e, inc: 0, lan: c.lan, argp: argp, m0: c.phase,
                   mu: barycentricMu(s.massSol * M_SUN, other) },
          children: []
        };
      };
      var aKm = c.aBin * AU;
      var sa = mkStar('b0a', A, MB, aKm * MB / Mt, 0); letter = 'B';
      var sb = mkStar('b0b', B, MA, aKm * MA / Mt, Math.PI);
      star.kind = 'barycentre';
      /* An odder sun's variant is the brighter star's, not the empty point
       * they turn about (THE ODDER SUNS). */
      if (star.variant) {
        stampVariant(sa, star);
        delete star.variant; delete star.variantLabel; delete star.variantCls; delete star.variantData;
      }
      /* `type` stays the chart's class (galaxy.test holds the map preview to
       * the system); Sim.starLabel prints the pair from sys.stars. */
      star.pairType = A.cls + '+' + B.cls;
      star.binary = { aBin: c.aBin, e: c.e };
      star.children.push(sa, sb);
      made.push(sa, sb);
      letter = 'C';
    } else {
      letter = 'B';
    }
    if (mult.distant) {
      var d = mult.distant, C = d.C;
      var sc = {
        id: 'b0c', name: starName + ' ' + letter, kind: 'star', type: C.cls,
        mass: C.massSol * M_SUN, radius: C.radius, color: C.color, temp: C.temp,
        luminosity: C.luminosity, distant: true,
        orbit: { parent: star.id, a: d.aOut * AU, e: d.e, inc: d.inc, lan: d.lan, argp: d.argp, m0: d.m0 },
        children: []
      };
      star.children.push(sc);
      made.push(sc);
    }
    return made;
  }

  /* ---- A GIANT IN A WARM ZONE, AND THE MOON UNDER IT (2026-11-20) --------
   * Astra's postcard: a living moon with a giant filling its sky. Measured
   * first: in this galaxy it never happens. Giants form past the frost
   * line, every one of the ten moons of a giant in 160 systems was cold,
   * thin-aired and light, and no gap in any warm chain is wide enough to
   * hold a Jupiter with ten mutual Hill radii either side (diag-stars3.js,
   * 0 of 200) - so one cannot be slipped among the planets you already
   * have without moving them.
   *
   * A distant companion's sky is empty, though. So her warm zone is where
   * it goes: a giant that migrated in to her S0 ~ 0.85-1.25 (hot Jupiters
   * and warm Jupiters are the commonest giants found around other stars),
   * inside the Holman-Wiegert limit her partner leaves her, with one moon
   * that is a world - terran or ocean, Earth-heavy, real air - and a
   * pebble or two further out. WARM_GIANT_P of the companions that have
   * room get one. Their own fork, keyed by the companion; ids b0c1.. at
   * the end of every list. The ports over and on the moon come later
   * (attachCompanionPorts), once the system's markets and timetable exist,
   * the way a dig's port does. */
  /* 0.35, not more: at 0.75 it put a postcard moon in 27% of all systems
   * (41 of 150), which is not a postcard any more. Warm Jupiters are found
   * round roughly a tenth of Sun-like stars; this lands near that. */
  var WARM_GIANT_P = 0.35;
  function buildCompanionWorlds(C, root, sys0, rng) {
    if (!C || !C.distant) return [];
    var roll = rng.next(), s0 = rng.range(0.85, 1.25), gMassE = rng.logRange(90, 650), gEcc = rng.range(0, 0.04);
    var gInc = rng.range(0, 4) * DEG, gLan = rng.angle(), gArgp = rng.angle(), gM0 = rng.angle();
    var mType = rng.pick(['terran', 'terran', 'ocean']), mMassE = rng.range(0.35, 1.25);
    /* 6-14 giant radii: Io to Ganymede. Seen from the moon the giant spans
     * 8-19 degrees - the sky Astra asked for. The first cut (14-32) left a
     * 4-degree coin in the probe's screenshot. */
    var mFrac = rng.range(6, 14), mEcc = rng.range(0, 0.015), mInc = rng.range(0, 2) * DEG;
    var mLan = rng.angle(), mArgp = rng.angle(), mM0 = rng.angle(), nPebbles = rng.int(0, 2);
    var muRoot = root.mass / (root.mass + C.mass);
    var aStab = S_LIMIT_SAFETY * Math.max(0, aCritS(C.orbit.e, muRoot)) * C.orbit.a / AU;
    var aG = Math.sqrt(C.luminosity / s0);                     // AU
    if (roll >= WARM_GIANT_P || !(aG * 1.3 < aStab)) return [];
    var gMass = gMassE * M_EARTH, gDef = PLANET_TYPES.gasGiant;
    var giant = {
      id: 'b0c1', name: C.name + ' I', kind: 'planet', type: 'gasGiant', typeName: gDef.name,
      mass: gMass, radius: radiusFromMass(gMass, gDef.density), color: gDef.color, albedo: gDef.albedo,
      insolation: C.luminosity / (aG * aG), habitable: false, habitableGlobal: false, habitableBand: null,
      tidallyLocked: false, tipped: false, warmGiant: true,
      atmosphere: makeAtmosphere('gasGiant', rng), composition: atmosphereComposition('gasGiant', rng),
      orbit: { parent: C.id, a: aG * AU, e: gEcc, inc: gInc, lan: gLan, argp: gArgp, m0: gM0 },
      children: []
    };
    var hill = hillRadius(gMass, C.mass, giant.orbit.a, gEcc);
    var mDef = PLANET_TYPES[mType], mMass = mMassE * M_EARTH;
    var aM = Math.min(giant.radius * mFrac, hill * 0.3);
    /* Round a small companion the giant's Hill sphere is small, and the cap
     * above can drag the moon in to two giant radii - inside the Roche
     * limit, with the giant 50 degrees across. No such moon; no such world. */
    if (aM < giant.radius * 5) return [];
    var moon = {
      id: 'b0c2', name: giant.name + ' a', kind: 'moon', type: mType, typeName: mDef.name + ' moon',
      mass: mMass, radius: radiusFromMass(mMass, mDef.density), color: mDef.color, albedo: mDef.albedo,
      insolation: giant.insolation, habitable: true, habitableGlobal: true, habitableBand: 'global',
      tidallyLocked: false, tipped: false,
      atmosphere: makeAtmosphere(mType, rng), composition: atmosphereComposition(mType, rng),
      orbit: { parent: giant.id, a: aM, e: mEcc, inc: mInc, lan: mLan, argp: mArgp, m0: mM0 },
      children: []
    };
    giant.children.push(moon);
    var aP = aM;
    for (var k = 0; k < nPebbles; k++) {
      aP *= rng.range(1.7, 2.6);
      var pr = rng.logRange(150, 900), pm = (4 / 3) * Math.PI * Math.pow(pr * 1000, 3) * 2600;
      if (aP > hill * 0.4) break;
      giant.children.push({
        id: 'b0c' + (3 + k), name: giant.name + ' ' + LETTERS[k + 1], kind: 'moon', type: 'moon',
        typeName: 'Rocky moon', mass: pm, radius: pr, color: '#8d8579', atmosphere: null,
        orbit: { parent: giant.id, a: aP, e: rng.range(0, 0.03), inc: rng.range(0, 6) * DEG,
                 lan: rng.angle(), argp: rng.angle(), m0: rng.angle() },
        children: []
      });
    }
    C.children.push(giant);
    return [giant, moon];
  }

  /* The ports over and on the companion's living moon: a station and a pad,
   * attached the way a dig's port is (Digs.makePort) - markets, dressing and
   * routes of their own - so not one existing timetable moves. Ferries
   * between them carry people by the moon's appeal, as everywhere else. */
  function attachCompanionPorts(sys, opts) {
    var moon = sys.byId && sys.byId.b0c2, giant = sys.byId && sys.byId.b0c1;
    if (!moon || !giant || opts.empty) return [];
    var rng = new RNG(sys.seed + '|companion-ports');
    var fac = (sys.ports || []).filter(function (p) { return p.faction && !p.playerStation; })[0];
    var made = [];
    var st = makeStation(moon, giant, rng, []);
    if (st) { st.id = 'b0cp1'; made.push(st); }
    if (surfaceGravity(moon) <= MAX_SURFACE_G) {
      var pad = makeSurfacePort(moon, rng, 0, new RNG(sys.seed + '|companion-ug'), false);
      pad.id = 'b0cp2';
      made.push(pad);
    }
    /* Every habitable world has at least two ports (economy.test holds the
     * whole galaxy to it): where the pad or the first station would not go,
     * another station over her makes up the pair. */
    for (var extra = 3; made.length < 2 && extra < 6; extra++) {
      var st2 = makeStation(moon, giant, rng, made.filter(function (p) { return p.orbit && !p.surface; })
        .map(function (p) { return p.orbit.a; }));
      if (st2) { st2.id = 'b0cp' + extra; made.push(st2); }
    }
    /* A moon close in to her giant has a Hill sphere too small to hang a
     * station in at all; then the second port is a second pad. */
    if (made.length < 2 && surfaceGravity(moon) <= MAX_SURFACE_G) {
      var pad2 = makeSurfacePort(moon, rng, 1, new RNG(sys.seed + '|companion-ug2'), false);
      pad2.id = 'b0cp6';
      made.push(pad2);
    }
    settleLatePorts(sys, moon, made, 'companion', fac ? fac.faction : null, opts);
    return made;
  }

  function appealLib() {
    return global.Appeal || (typeof require !== 'undefined' ? require('./appeal.js') : null);
  }

  /* ---- PORTS ADDED AFTER GENERATION, settled the same way every time ------
   * A port made once the system is otherwise finished (the companion moon's,
   * a resort pad) has missed the passes the others went through, so it
   * takes them here, in the same order: the walk inland and the sea
   * platform (ground.test and seaplatform.test hold every pad to both), then
   * a market, dressing and routes, each from a stream named for `tag` and
   * the port's id, so not one existing timetable moves. Ferries over an
   * appealing world carry people, as everywhere else. */
  function settleLatePorts(sys, world, made, tag, faction, opts) {
    var Wi = inlandWeather();
    var mpads = made.filter(function (p) { return p.surface && typeof p.lat === 'number'; });
    /* Spaced against every pad already on the world, not just the new ones. */
    var others = (world.children || []).filter(function (c) { return c.surface && typeof c.lat === 'number'; });
    if (mpads.length && !opts.noInland && Wi && Wi.dryAt && Wi.padDir && Wi.digFloor(world) !== null) {
      var all = others.concat(mpads);
      mpads.forEach(function (p) { movePadInland(Wi, world, p, all); });
      delete world._inlandNone;
      if (!opts.noSea && Wi.terrainOf && !Wi.terrainOf(world).lava && world.type !== 'desert') {
        mpads.forEach(function (p) { if (p.coastal) makeSeaPlatform(p, world, sys); });
      }
    }
    made.forEach(function (p) {
      p.faction = faction;
      attachPort(sys, world, p);
      if (Eco.buildPortMarket) {
        Eco.buildPortMarket(p, world, sys, new RNG(sys.seed + '|' + tag + '-market|' + p.id));
        if (p.forceRole === 'fab') Eco.chipsMade(sys, p);
        if (Eco.worksMade) Eco.worksMade(sys, p);            // a foundry, powder mill, parts works or arsenal
        Eco.chipsBought(p);
        if (Eco.signature) Eco.signature(p.market.rows);
        if (Eco.worksWanted) Eco.worksWanted(p);
      }
      dressPort(sys, p, new RNG(sys.seed + '|' + tag + '-dress|' + p.id));
      p.livery = 'civ';
      if (p.forceRole === 'fab') { stampLivery(sys, p); Eco.feedOnContract(p); Eco.nearSupplyOf(sys, 'chips'); }
      else if (Eco.WORKS && Eco.WORKS[p.forceRole]) {
        stampLivery(sys, p); Eco.feedOnContract(p);
        /* Alloys were on the board before any foundry was, so their prices
         * in the ports already here stay where they were. */
        if (Eco.WORKS[p.forceRole].makes !== 'alloys') Eco.nearSupplyOf(sys, Eco.WORKS[p.forceRole].makes);
      }
      /* A sea terminal is built after the works, so it has not heard that
       * what they make is made here. */
      else if (p.seaTerminal && Eco.WORKS) {
        sys.ports.forEach(function (w) {
          var W = w.forceRole && Eco.WORKS[w.forceRole];
          if (W && W.makes !== 'alloys') Eco.nearSupplyOf(sys, W.makes, p);
        });
      }
      growToLeast(p);
    });
    var Ap = appealLib();
    var a = Ap ? Ap.of(sys, world) : null;
    made.forEach(function (p) {
      var routes = addPortRoutes(sys, p, new RNG(sys.seed + '|' + tag + '-traffic|' + p.id), 0) || [];
      routes.forEach(function (r) {
        if (r.cls === 'shuttle' && r.local && a && a.score >= SHUTTLE_SEATS_FROM && !r.souls) {
          r.souls = Math.max(2, Math.round(SHUTTLE_SEATS * a.score));
        }
        /* The seats were filled before this port was built (fillLinerSeats), and
         * a liner with nobody aboard is not one. */
        if (r.cls === 'liner' && !r.souls) r.souls = Math.max(12, Math.round(r.size * SOULS_PER_SIZE));
      });
    });
  }

  /* ---- THE RESORT PAD (worlds worth visiting, slice 3, 2026-11-20) --------
   * claude/worlds-people-and-infrastructure.md: "The most appealing worlds
   * get a guaranteed second ground port, off their own forked substream so
   * no existing pad moves." So: every postcard world a ship can land on that
   * has fewer than two ground ports gets an open-air resort, built last,
   * with ids of its own (<world>rs, <world>rs2). Open air because a resort
   * is the view; never a buried bay. Its faction is the world's own where it
   * has ports, else the system's. */
  var RESORT_FROM = 0.7;                 // postcard (appeal.js tiers)
  /* Named to sell the place, not after the working pads' stock (no "Low
   * Resort", no "Groundside Spa"). */
  var RESORT_PRE = ['Clearwater', 'Summerhill', 'Larkspur', 'Stillwater', 'Brightwater', 'Goldenrod',
                    'Long Light', 'Seaview', 'Highmeadow', 'Amberlea', 'Silverfall', 'Halcyon'];
  var RESORT_SUF = ['Resort', 'Spa', 'Retreat', 'Lodge', 'Springs', 'Terraces'];
  function attachResortPads(sys, opts) {
    if (opts.empty || opts.noResorts) return [];
    var Ap = appealLib();
    if (!Ap) return [];
    var sysFac = (sys.ports || []).filter(function (p) { return p.faction && !p.playerStation; })[0];
    var made = [];
    sys.bodies.slice().forEach(function (w) {     // a copy: attachPort adds to sys.bodies
      if (w.kind !== 'planet' && w.kind !== 'moon') return;
      if (surfaceGravity(w) > MAX_SURFACE_G) return;
      var a = Ap.of(sys, w);
      if (!a || a.score < RESORT_FROM) return;
      var ground = (w.children || []).filter(function (c) { return c.surface && c.docking !== false && !c.playerStation; });
      if (ground.length >= 2) return;
      var rng = new RNG(sys.seed + '|resort|' + w.id);
      var here = [];
      for (var k = ground.length; k < 2; k++) {
        var pad = makeSurfacePort(w, rng, k, null, !w.habitableGlobal);
        pad.id = w.id + 'rs' + (k === ground.length ? '' : '2');
        pad.name = rng.pick(RESORT_PRE) + ' ' + rng.pick(RESORT_SUF);
        pad.typeName = 'Resort';
        pad.resort = true;
        here.push(pad);
      }
      var own = (w.children || []).filter(function (c) { return c.faction && !c.playerStation; })[0] || sysFac;
      settleLatePorts(sys, w, here, 'resort', own ? own.faction : null, opts);
      made = made.concat(here);
    });
    return made;
  }

  /* ---- THE SEA TERMINAL OFF A CITY'S COAST (2026-12-29) -------------------
   *
   * Astra: "Seaports should be set off the coast of a city port as well" -
   * and, shown that no sea platform has a coast (seaCitySite, above), chose
   * both answers: a floating town at every platform there is, and a NEW
   * sea platform standing off the land cities.
   *
   * BUILT, NOT CONVERTED, and last of everything, for the fab's reason:
   * turning a ground port into a platform would put every career docked
   * there in a different building a thousand kilometres away. So the city
   * stays what and where it is and gets a platform of its own - id
   * <city>sea, its own streams, settled by settleLatePorts as a resort is -
   * and no port, market, route, worker or escort that was there before it
   * moves (test/seaterminal.test.js generates with and without and
   * compares; the universe pin lists them as added).
   *
   * WHERE: the nearest open sea to the city that will hold the rig.
   *   - OPEN SEA is as far under the sea's level as a city has to stand
   *     over it (Weather.digFloor, mirrored): sea in the picture at every
   *     altitude, over the whole of the rig's reach and 200 m more. Not
   *     under the ice, where there is one.
   *   - INSIDE THE BAND on a twilight world, as every pad there is
   *     (twilight.test holds them to it, for the sun's height).
   *   - SEA_TERM_CLEAR_KM from any other platform, so two cities on one
   *     gulf do not stand their rigs in each other's traffic.
   * Found by rings out from the city, each 12% wider than the last, then
   * closed in along the bearing that struck water: nearest to within a
   * kilometre on that bearing and an eighth of the distance round it. A
   * search, not a draw.
   *
   * HOW FAR IS "OFF THE COAST" - measured, because the first guess would
   * have been wrong by an order of magnitude. This terrain's coasts are
   * broad (the elevation field is planet-scale): over kawartha's 331
   * cities on worlds with sea, the nearest open water is 47 km at best,
   * 357 km for the median terran city and 1,365 for the median tundra
   * one. Within 150 km: 11 cities. Within 250: 60. Within 500: 170. Past
   * that the "coast" is another ocean. SEA_TERM_MAX_KM is 500, which is
   * about half the cities; nearer and almost nothing qualifies.
   *
   * THE PAIR, additive on both: the terminal carries `seaTerminal`,
   * `seaCityPort` (the city's id) and `seaCityKm`; the city carries
   * `seaTerminalId`. No floating town - its city is the
   * one ashore - so Gen.seaCity answers null for it and Gen.seaCityPort
   * answers the city; Sim.seaCityBasis knows both kinds. Its first route
   * is the hop to its city (addPortRoutes). */
  var SEA_TERM_MAX_KM = 500;
  var SEA_TERM_FROM_KM = 30;             // no coast anywhere is narrower than 37
  var SEA_TERM_CLEAR_KM = 20;
  var SEA_TERM_SUF = ['Roads', 'Seaport', 'Sea Terminal', 'Outer Harbour'];
  function seaTerminalSite(W, w, city, platforms) {
    var T = W.terrainOf(w), floor = W.digFloor(w);
    if (floor === null || T.lava || w.type === 'desert') return null;
    var wet = T.ocean - (floor - T.ocean), R = w.radius;
    var q0 = qOfLatLon(city.lat, city.lon), tg = tangentsAt(q0);
    var foot = seaLayout().reach + 0.2;
    var band = w.kind === 'planet' ? w.habitableBand : null, ringLon = null;
    if (band === 'terminator') {
      var l = ((city.lon % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      ringLon = (l < Math.PI ? 1 : -1) * (Math.PI / 2 - TWILIGHT_PAD_SUNWARD);
    }
    var others = platforms.map(function (o) { return qOfLatLon(o.lat, o.lon); });
    function under(q) {
      var ll = latLonOfQ(q);
      return W.elevationAt(w, W.padDir(w, ll.lat, ll.lon)) <= wet;
    }
    function holds(q) {
      var ll = latLonOfQ(q);
      if (Math.abs(ll.lat) > 1.45) return false;
      if (band === 'equator' && Math.abs(ll.lat) > TWILIGHT_BAND_LAT) return false;
      if (ringLon !== null) {
        var dl = Math.atan2(Math.sin(ll.lon - ringLon), Math.cos(ll.lon - ringLon));
        if (Math.abs(dl) > TWILIGHT_RING_LON) return false;
      }
      if (!under(q)) return false;
      var t2 = tangentsAt(q);
      for (var k = 0; k < 8; k++) if (!under(stepFrom(q, t2, foot / R, k * Math.PI / 4))) return false;
      if (W.terrainAt && W.terrainAt(w, W.padDir(w, ll.lat, ll.lon)).ice > 0.05) return false;
      for (var o = 0; o < others.length; o++) if (angleBetween(q, others[o]) * R < SEA_TERM_CLEAR_KM) return false;
      return true;
    }
    var max = Math.min(SEA_TERM_MAX_KM, Math.PI * R * 0.5), prev = SEA_TERM_FROM_KM / 1.12;
    for (var d = SEA_TERM_FROM_KM; d <= max; prev = d, d *= 1.12) {
      var n = 48;
      for (var k = 0; k < n; k++) {
        var bear = 2 * Math.PI * k / n;
        if (!holds(stepFrom(q0, tg, d / R, bear))) continue;
        /* Closed in along this bearing: the nearest point of it that holds. */
        var lo = prev, hi = d;
        while (hi - lo > 1) {
          var mid = (lo + hi) / 2;
          if (holds(stepFrom(q0, tg, mid / R, bear))) hi = mid; else lo = mid;
        }
        var ll = latLonOfQ(stepFrom(q0, tg, hi / R, bear));
        return { lat: ll.lat, lon: ll.lon, km: hi };
      }
    }
    return null;
  }
  function attachSeaTerminals(sys, opts) {
    if (opts.empty || opts.noInland || opts.noSea || opts.noSeaTerminals) return [];
    var W = inlandWeather();
    if (!W || !W.terrainOf || !W.digFloor || !W.elevationAt) return [];
    var made = [];
    sys.bodies.slice().forEach(function (w) {     // a copy: attachPort adds to sys.bodies
      if (w.kind !== 'planet' && w.kind !== 'moon') return;
      if (W.digFloor(w) === null) return;
      /* The cities: ground ports anyone can dock at. Not hers, not a
       * site nobody lists (some are not built until a career finds them,
       * and a terminal off one would appear the day it was). Nor a berth
       * a restricted system keeps off the sheets (2026-12-31): its
       * terminal would be an open market beside it, and a system whose
       * every market is classified is meant to have no main port and no
       * fuel contract for its link buoy (linkbuoy.test.js, Beta Noynx on
       * seed tut-3, which a terminal there broke). */
      var cities = (w.children || []).filter(function (c) {
        return c.surface && !c.seaPlatform && typeof c.lat === 'number' && c.docking !== false &&
               !c.playerStation && !c.classified && (sys.blackSites || []).indexOf(c) < 0;
      });
      cities.forEach(function (city) {
        if (sys.byId[city.id + 'sea']) return;
        var platforms = (w.children || []).filter(function (c) { return c.seaPlatform; });
        var site = seaTerminalSite(W, w, city, platforms);
        if (!site) return;
        var rng = new RNG(sys.seed + '|seaterm|' + city.id);
        var pad = makeSurfacePort(w, rng, 0, null, !w.habitableGlobal);
        pad.id = city.id + 'sea';
        /* Named for its city: "Kestrel Groundport" has "Kestrel Roads". */
        var stem = String(city.name || '').split(' ');
        if (stem.length > 1) stem.pop();
        pad.name = stem.join(' ') + ' ' + rng.pick(SEA_TERM_SUF);
        pad.lat = site.lat; pad.lon = site.lon;
        makeSeaPlatform(pad, w, sys);
        delete pad.seaCity;
        pad.typeName = 'Sea Terminal';
        pad.platformWhy = 'the sea terminal of ' + city.name + ', ' + Math.round(site.km) + ' km off its coast';
        /* A TRADING PORT, whatever it would have rolled (the draw is still
         * taken, Economy.buildPortMarket). Left to the roll, three of
         * kawartha's 121 came up mining or reprocessing: a mine with no
         * ground under it, where every surface mine is sited on its ore
         * (ground.test, "a surface mining port stands on rich ground").
         * And it is what a terminal is - the city's goods, across a quay. */
        pad.forceRole = 'highport';
        pad.seaTerminal = true;
        pad.seaCityPort = city.id;
        pad.seaCityKm = site.km;
        city.seaTerminalId = pad.id;
        var o2 = {};
        for (var k in opts) o2[k] = opts[k];
        o2.noInland = true;                      // it stands where it was put: on the water
        settleLatePorts(sys, w, [pad], 'seaterm', city.faction || null, o2);
        made.push(pad);
      });
    });
    return made;
  }
  function seaCityPort(sys, port) {
    return (sys && sys.byId && port && port.seaCityPort && sys.byId[port.seaCityPort]) || null;
  }

  /* ---- THE MICROCHIP FAB (2026-12-25) -------------------------------------
   * A station that makes the chips every computer, robot and AI core starts
   * from. Built, not converted: turning an old port into one would have put
   * every career docked there into a different building, which is what the
   * universe pin is for. So it is an orbital of its own, made last like the
   * companion's ports and the resorts, with an id of its own (<world>fab)
   * and a stream of its own, and nothing that was there before it moves.
   *
   * WHERE: over the system's most developed world, if that world is built
   * up enough to make computers (FAB_FROM), with room between the stations
   * already there. One to a system, and not in every system.
   *
   * HOW MANY, measured (tools/measure-fabs.cjs, 360 claimed systems near
   * forty homes): nearly every one of them has a world that would do, and a
   * fab over each would make chips something you never have to go and get.
   * Astra chose 3.875 systems in ten (2026-12-26). Economy.TUNE.fabShare is
   * the share of the systems that COULD have one, so it is a little higher:
   * 0.397 gives 38.75% of 20,000 systems in a hundred galaxies. The nearest
   * is a jump or two from home, and most systems buy from somebody else's.
   * It is settled before release because moving it adds a station to some
   * careers and takes one out of others. */
  var FAB_FROM = 0.52;
  var FAB_PRE = ['Vantage', 'Clearline', 'Halide', 'Meridian', 'Stepper', 'Argon', 'Tessera', 'Quartz',
                 'Lattice', 'Whitelight', 'Finescale', 'Stillpoint'];
  var FAB_SUF = ['Fab', 'Foundry', 'Wafer Works', 'Microworks'];
  function attachFab(sys) {
    if (sys.empty || !(sys.ports || []).length || !Eco.chipsMade) return null;
    /* A black site is no part of this answer. Some are not built until a
     * career has been pointed at them, and a fab that made room for one
     * would jump to another orbit the day it was. */
    function known(c) { return isStation(c) && (sys.blackSites || []).indexOf(c) < 0; }
    var world = null;
    sys.bodies.forEach(function (b) {
      if (!b.economy || !b.orbit || !(b.economy.dev >= FAB_FROM)) return;
      if (!(b.children || []).some(known)) return;           // somebody has to live there already
      if (!world || b.economy.dev > world.economy.dev) world = b;
    });
    if (!world) return null;
    if (!((RNG.hashString('chipfab|' + sys.seed + '|' + world.id) % 1000) / 1000 < Eco.TUNE.fabShare)) return null;
    var up = (world.children || []).filter(function (c) { return known(c) && c.orbit && !c.surface; });
    var rng = new RNG(sys.seed + '|fab|' + world.id);
    var st = makeStation(world, sys.byId[world.orbit.parent] || sys.root, rng, up.map(function (c) { return c.orbit.a; }));
    if (!st) return null;
    st.id = world.id + 'fab';
    st.name = rng.pick(FAB_PRE) + ' ' + rng.pick(FAB_SUF);
    st.forceRole = 'fab';
    var own = up.concat((world.children || []).filter(known), sys.ports.filter(known)).filter(function (c) { return c.faction; })[0];
    settleLatePorts(sys, world, [st], 'fab', own ? own.faction : null, {});
    return st;
  }

  /* ---- THE WORKS (2026-12-26) ---------------------------------------------
   * The foundry, the powder mill, the parts works and the arsenal, whose
   * recipes are in economy.js (WORKS). There are four, and not one, so
   * that owning the chain means hauling between places. Built the way the fab
   * was and for its reason: each is a port of its own, made last, with an id
   * and a stream of its own, so nothing that was there before moves.
   *
   * WHERE each one stands is what it does:
   *
   *   foundry     on the ground of an airless moon or rock, beside a mine
   *               there. Half the ore is waste, so it is left where it was
   *               dug; and slag has to float off the melt, so there has to
   *               be some weight. Zero g will not do.
   *   powder mill alone in orbit over a world with no other port at all,
   *               because one day it will go up.
   *   parts works in orbit over the world with the shipyard: people at
   *               machine tools, next door to who buys.
   *   arsenal     over the world the garrison is based at, or failing a
   *               garrison the shipyard's, where the Syndicate holds the sky.
   *
   * HOW MANY: Economy.TUNE.worksShare, the share of the systems that COULD
   * have one which do, set so that each is something you go and find
   * (tools/measure-works.cjs has the counts). */
  var WORKS_NAMES = {
    foundry:    { pre: ['Cinder', 'Ironside', 'Redheart', 'Slagfall', 'Anvil', 'Crucible', 'Hearth', 'Bellmetal'], suf: ['Foundry', 'Smelter', 'Castings', 'Melt'] },
    powdermill: { pre: ['Farpost', 'Quietside', 'Longfuse', 'Lonely', 'Tinder', 'Saltpetre', 'Flint', 'Outlier'], suf: ['Powder Mill', 'Magazine', 'Propellant', 'Motor Works'] },
    partsworks: { pre: ['Bearing', 'Truegauge', 'Millwright', 'Keystone', 'Fairlead', 'Spindle', 'Journeyman', 'Capstan'], suf: ['Parts Works', 'Machine Shop', 'Fittings', 'Components'] },
    arsenal:    { pre: ['Bulwark', 'Garrison', 'Palisade', 'Broadside', 'Vigil', 'Redoubt', 'Ordnance', 'Sentry'], suf: ['Arsenal', 'Armoury', 'Munitions', 'Ordnance Works'] }
  };
  var WORKS_TAG = { foundry: 'fdy', powdermill: 'pwd', partsworks: 'prt', arsenal: 'ars' };
  function attachWorks(sys, opts) {
    if (sys.empty || !(sys.ports || []).length || !Eco.WORKS || !Eco.worksMade) return [];
    var dark = sys.blackSites || [];
    /* A black site is no part of this answer, for the fab's reason; nor is a
     * fab or another works, so each stands where it would without the rest. */
    function known(c) { return isStation(c) && dark.indexOf(c) < 0 && !(c.forceRole && !c.fleet); }
    var ports = sys.ports.filter(known);
    function roleOver(role) {
      var best = null;
      ports.forEach(function (p) {
        var w = p.parentBody;
        if (!p.market || p.market.role !== role || !w || !w.orbit) return;
        if (!best || (w.economy && best.economy && w.economy.dev > best.economy.dev)) best = w;
      });
      return best;
    }
    function airless(b) { return !b.atmosphere && (b.kind === 'moon' || b.kind === 'planet') && b.type !== 'gasGiant' && b.type !== 'iceGiant'; }
    function siteOf(role) {
      if (role === 'foundry') {
        var ore = null, most = 0;
        ports.forEach(function (p) {
          var w = p.parentBody, r = p.market && p.market.rows.ores;
          if (!r || !w || !airless(w) || surfaceGravity(w) > MAX_SURFACE_G || !(r.prod > most)) return;
          most = r.prod; ore = w;
        });
        return ore;
      }
      if (role === 'powdermill') {
        /* The least of the empty worlds there is room over, and never one a
         * port of any kind stands on. */
        var worlds = sys.bodies.filter(function (b) {
          return (b.kind === 'moon' || b.kind === 'planet') && b.orbit && b.economy && !b.habitable &&
                 !(b.children || []).some(isStation);
        });
        return worlds.length ? worlds[RNG.hashString('powdersite|' + sys.seed) % worlds.length] : null;
      }
      if (role === 'partsworks') return roleOver('shipyard');
      var navy = (sys.patrols || []).filter(function (p) { return p.kind === 'navy' && !p.passing; })[0];
      if (navy) {
        var held = ports.filter(function (p) { return p.faction === navy.faction && p.parentBody && p.parentBody.orbit; });
        held.sort(function (a, b) { return ((b.market && b.market.pop) || 0) - ((a.market && a.market.pop) || 0) || (a.id < b.id ? -1 : 1); });
        if (held.length) return held[0].parentBody;
      }
      return sys.heldBy === 'syndicate' || navy ? roleOver('shipyard') : null;
    }
    var made = [];
    Object.keys(Eco.WORKS).forEach(function (role) {
      var share = Eco.TUNE.worksShare[role];
      if (!((RNG.hashString('works|' + role + '|' + sys.seed) % 1000) / 1000 < share)) return;
      var world = siteOf(role);
      if (!world) return;
      var rng = new RNG(sys.seed + '|works|' + role + '|' + world.id), st;
      if (role === 'foundry') {
        var n = (world.children || []).filter(function (c) { return known(c) && c.surface; }).length;
        st = makeSurfacePort(world, rng, n, null, false);
      } else {
        /* Clear of every orbital already up there, the ones built late too. */
        var up = (world.children || []).filter(function (c) { return isStation(c) && dark.indexOf(c) < 0 && c.orbit && !c.surface; });
        st = makeStation(world, sys.byId[world.orbit.parent] || sys.root, rng, up.map(function (c) { return c.orbit.a; }));
      }
      if (!st) return;
      var nm = WORKS_NAMES[role];
      st.id = world.id + WORKS_TAG[role];
      st.name = rng.pick(nm.pre) + ' ' + rng.pick(nm.suf);
      st.forceRole = role;
      var own = (world.children || []).filter(known).concat(ports).filter(function (c) { return c.faction; })[0];
      settleLatePorts(sys, world, [st], 'works-' + role, own ? own.faction : null, {});
      /* The navy's own arsenal at a warship yard is no more on the sheets
       * than the berths round it (buildBlackSites, which has been by). */
      if (opts && opts.restricted && !opts.noBlackSites) quietBerth(st);
      made.push(st);
    });
    return made;
  }

  /* THE FTL LINK BUOY (2026-12-29, stage 1 of the link buoy and radio
   * routing design). Every claimed system has one: the body of the star's
   * uplink, which until now was a rule with no place (comsats.js UPLINK).
   * A mast in a high orbit over the main port's world, that can be seen,
   * locked and flown to, and that nothing docks with.
   *
   * WHICH WORLD: the one the system's main port is on (mainPort below),
   * so the buoy and the uplink's fuel contract, which reads the same
   * function, cannot name different places.
   *
   * A PLANET, NEVER A MOON: the orbit falls back to 0.4 of the host's Hill
   * radius where 14 radii will not fit, and 0.4 Hill of a small moon is
   * under its ground. A main port on a moon puts the buoy over the planet
   * above it. AND NEVER THE PRIMARY STAR: a body whose parent is the root
   * moves the jump ring (slipspace.js jumpRingRadius walks the root's
   * children), and every wake in the system with it. With no main port it
   * goes to the innermost planet instead, each planet's orbit measured
   * about its own parent, so a companion star's worlds are counted with
   * the primary's.
   *
   * ITS NAME IS FIXED, 'Link buoy'. The generator is not handed the
   * galaxy's star, and sys.name lacks the Greek-letter prefix the chart
   * gives a star in 45 / 55 / 60 claimed systems (kawartha / ontario /
   * manifest), so a name composed here would be the wrong star's in those.
   * Where the star's name belongs it is added by the reader, from G.here.
   *
   * children, type, depth AND color ARE SET because the focus cycle
   * (main.js cycleFocus) reads them off every body unguarded. mass and mu
   * are 0: it pulls on nothing. market is null and docking false: it is a
   * station by kind, so every list of a system's bodies shows it, and not
   * a port, so nothing trades, berths or routes a hull there.
   *
   * NOT KEPT CLEAR OF THE PORTS' ORBITS. makeStation places a port outside
   * 0.82 to 1.22 of every other port's radius; the buoy is not, because it
   * must draw nothing that depends on which ports exist. Measured: 11 / 4
   * / 11 buoys sit within 3% of a station's orbit, the nearest 86.7 km
   * clear of the hull (Lantern Relay, Gamma Sefran, kawartha). Accepted by
   * the stage 1 plan (its decision 7): two things on nearly one period
   * that never part, and moving it is free until the universe pin is next
   * recorded.
   *
   * THREE DRAWS, from a substream of its own: m0, inc, lan, in that order,
   * taken before the host is looked for so the stream does not depend on
   * the host. argp is 0 and is not drawn. A fourth draw later is a new
   * label, never a fourth draw on this one. */
  var LINK_BUOY = { A_RADII: 14, HILL_FRAC: 0.4, MIN_RADII: 3, RADIUS_KM: 0.03, INC_MAX_DEG: 5, COLOR: '#9fd8ff' };

  /* THE SYSTEM'S MAIN PORT (2026-12-29): the rule the uplink's fuel
   * contract had (missions.js), moved here so the buoy stands where the
   * contract delivers. Of sys.ports, in that order: the ones with a
   * market that are not classified, not dug, not the player's, not the
   * fleet's and not a carrier; the first highport among them, else the
   * first. Generator data only, so it gives one answer whoever asks and
   * whatever is loaded: the fleet's port is told by p.fleet and the
   * carrier's role, not by asking Combat. Not classified is new with the
   * move: a black site is no place to send a civil fuel load, and a port
   * that appears only when a career finds it must not be able to take
   * the buoy with it. */
  function mainPort(sys) {
    var ports = (sys && sys.ports) || [], first = null;
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i];
      if (!p.market || p.classified || p.dug || p.playerStation || p.fleet || p.market.role === 'carrier') continue;
      /* Nor a works (2026-12-26): one can be the only civil port a system has,
       * and the buoy stands where it would without it. */
      if (Eco.WORKS && Eco.WORKS[p.market.role]) continue;
      /* Nor a sea terminal (2026-12-31). The buoy is hung over the main
       * port's world BEFORE the terminals are added, and a terminal is
       * always a highport: where a system had no highport of its own, the
       * terminal became the main port afterwards, and the buoy's fuel
       * contract (missions.js) was sent to a rig on another world than the
       * buoy stands over. Measured on kawartha: 6 of 221 claimed systems,
       * all 6 on the wrong world. A terminal is its city's outwork, never
       * the system's chief port. */
      if (p.seaTerminal) continue;
      if (p.market.role === 'highport') return p;
      if (!first) first = p;
    }
    return first;
  }

  function attachLinkBuoy(sys, base, opts) {
    if (!sys || !opts || !opts.faction || opts.empty || opts.noBuoy) return null;
    var rng = base.fork('linkbuoy');
    var m0 = rng.angle(), inc = rng.range(0, LINK_BUOY.INC_MAX_DEG) * DEG, lan = rng.angle();
    function up(b) { return b.parentBody || (b.orbit && sys.byId[b.orbit.parent]) || null; }
    var host = mainPort(sys);
    if (host) { host = up(host); while (host && host.kind !== 'planet') host = up(host); }
    if (!host) {
      for (var i = 0; i < sys.bodies.length; i++) {
        var b = sys.bodies[i];
        if (b.kind === 'planet' && b.orbit && (!host || b.orbit.a < host.orbit.a)) host = b;
      }
    }
    if (!host || !host.orbit || sys.byId[host.id + 'lb']) return null;
    var P = up(host) || sys.root;
    var hill = hillRadius(host.mass, P.mass, host.orbit.a, host.orbit.e);
    var a = LINK_BUOY.A_RADII * host.radius;
    if (a > LINK_BUOY.HILL_FRAC * hill) a = Math.max(LINK_BUOY.MIN_RADII * host.radius, LINK_BUOY.HILL_FRAC * hill);
    var buoy = {
      id: host.id + 'lb', name: 'Link buoy', kind: 'station', type: 'station', typeName: 'FTL link buoy',
      buoy: true, docking: false, market: null, faction: opts.faction.id,
      radius: LINK_BUOY.RADIUS_KM, mass: 0, color: LINK_BUOY.COLOR, children: [],
      depth: (host.depth || 0) + 1, mu: 0, parentBody: host,
      orbit: { parent: host.id, a: a, e: 0, inc: inc, lan: lan, argp: 0, m0: m0, period: K.period(a, host.mu) }
    };
    /* As attachPort joins a port, less the two lists that would make it
     * one: not sys.ports, not sys.pads. */
    if (!host.children) host.children = [];
    host.children.push(buoy);
    sys.bodies.push(buoy);
    sys.byId[buoy.id] = buoy;
    sys.buoy = buoy;
    if (sys._cache) sys._cache.t = NaN;
    sys._traffic = null; sys._ships = null;
    return buoy;
  }

  function generateSystem(seed, opts) {
    opts = opts || {};
    var base = new RNG(seed);
    var id = 0;

    /* --- the star ------------------------------------------------------ */
    var pre = starPreview(seed);
    /* A magnetar is nobody's, whatever the caller says: no port, no market,
     * no law. On a copy, so the caller's opts are not changed under it. */
    if (pre.exotic === 'mag' && !opts.empty) {
      var o2 = {};
      for (var ok in opts) o2[ok] = opts[ok];
      o2.empty = true;
      opts = o2;
    }
    var starMass = pre.mass;
    var luminosity = pre.luminosity;
    var starName = pre.name;

    var star = {
      id: 'b0', name: starName, kind: 'star', type: pre.cls,
      mass: starMass, radius: pre.radius, color: pre.color,
      temp: pre.temp,
      luminosity: luminosity, orbit: null, children: []
    };
    /* Only where there is something to say, so a main-sequence star is the
     * same object it always was, key for key. */
    if (pre.exotic) { star.exotic = pre.exotic; star.exoticLabel = pre.exoticLabel; }
    stampVariant(star, pre);
    star.metallicity = pre.metallicity;
    id = 1;

    /* Frost line and habitable zone both scale with the square root of
     * luminosity (equal-insolation surfaces).
     *
     * The HZ bounds are the OPTIMISTIC ones — the recent-Venus and
     * early-Mars limits, ~0.75 to ~1.77 — rather than the conservative
     * runaway-greenhouse pair (0.95–1.67) this used before. Both are real
     * numbers out of the exoplanet literature and the optimistic pair is
     * the one that says "could have held liquid water at some point",
     * which is the right question for a game about places people settled.
     *
     * It also fixes a geometry problem. Orbits step by a factor of
     * 1.30–1.75 each (below), so a zone spanning a ratio of 1.76 was
     * BARELY ONE ORBITAL SLOT WIDE: most systems dropped no planet in it
     * at all, and none could ever hold two. At 2.36 the zone is wide
     * enough that a system can have two neighbours in it, which is what
     * makes a settled system feel settled. */
    var frostAU = 2.7 * Math.sqrt(luminosity);
    var hzInner = 0.75 * Math.sqrt(luminosity);
    var hzOuter = 1.77 * Math.sqrt(luminosity);

    /* --- planetary orbits --------------------------------------------- */
    var pr = base.fork('planet-orbits');
    var count = pr.int(opts.minPlanets || 6, opts.maxPlanets || 12);
    var axes = [];
    /* opts.legacyOrbits builds the orbits and the zone's types exactly as
     * they were before stars stage 2. It is a test instrument and nothing
     * else: the suite uses it to show what moved and by how much. */
    var legacy = !!opts.legacyOrbits;
    if (legacy) {
      var a = pr.range(0.22, 0.55) * Math.sqrt(luminosity) * AU;
      for (var i = 0; i < count; i++) {
        axes.push(a);
        /* Titius-Bode-ish geometric spacing with jitter.
         *
         * The old floor of 1.42 was described as guaranteeing the
         * non-crossing constraint, but the actual constraint is looser than
         * that: two orbits do not cross while a₁(1+e) < a₂(1−e), and this
         * generator caps eccentricity at 0.09 (below), so the true floor is
         * 1.09/0.91 = 1.198. 1.30 keeps a comfortable margin over that and
         * fits noticeably more worlds into the habitable zone, which is the
         * whole point of the change. */
        a *= pr.range(1.30, 1.75);
      }
    } else if (pre.exotic === 'wd' || pre.exotic === 'giant') {
      axes = remnantAxes(pr, count, pre);
    } else {
      axes = warmChainAxes(pr, count, luminosity, pre.massSol, hzOuter);
    }

    var planets = [];
    for (var p = 0; p < axes.length; p++) {
      var prng = base.fork('planet-' + p);
      /* Own substream, same reason `ugr` is separate from `spr` below:
       * remote-spectroscopy composition is a feature added long after the
       * orbital mechanics that already read `prng` in sequence, and a draw
       * spliced into that sequence would shift every angle drawn after it
       * — a different orbit for the same seed. Forking a sibling instead
       * costs nothing and changes nothing that already existed. */
      var flavRng = base.fork('flavor-' + p);
      var aAU = axes[p] / AU;
      var insol = luminosity / (aAU * aAU);     // Earth = 1
      var type = classify(aAU, frostAU, hzInner, hzOuter, insol, prng, legacy);
      /* A pulsar's wind takes the air and the water off anything rocky it
       * can see: no seas, no living world, just bare rock. After classify,
       * so the draws are the ones any star would have made; only the
       * result is overruled. */
      if ((pre.exotic === 'ns' || pre.exotic === 'mag') && (type === 'terran' || type === 'ocean' ||
                                  type === 'desert' || type === 'tundra')) type = 'rocky';
      var def = PLANET_TYPES[type];

      var massKg;
      if (type === 'gasGiant') massKg = prng.logRange(60, 900) * M_EARTH;
      else if (type === 'iceGiant') massKg = prng.logRange(9, 45) * M_EARTH;
      else massKg = prng.logRange(0.06, 4.2) * M_EARTH;

      // Eccentricity: mostly near-circular, as real systems are.
      var ecc = Math.min(0.09, Math.abs(prng.gauss(0, 0.035)));
      // Inclination: a few degrees is realistic, but a system where every
      // orbit is coplanar wastes a 3D view, so one planet in six is a
      // "wanderer" on a steeply tilted orbit.
      var inc = prng.chance(0.16)
        ? prng.range(12, 31) * DEG
        : Math.abs(prng.gauss(0, 2.4)) * DEG;

      /* TWILIGHT WORLDS (2026-10-19).
       *
       * The old rule — in the habitable zone and terran or ocean — is
       * `habitableGlobal`, and it is still what every id- and draw-
       * sensitive site below reads (station host order, the port and pad
       * counts, pad latitude), so every station and pad any seed ever had
       * is still where it was, with the same id.
       *
       * On top of it, two kinds of world that live in a strip:
       *   - TIDALLY LOCKED. Close to a star, tides stop a world's day. One
       *     face bakes, the other freezes, and the ring between them — the
       *     terminator, where the star sits on the horizon forever — is
       *     temperate. That ring runs over both poles. The distance
       *     tides reach scales with the cube root of the star's mass; the
       *     0.45 AU constant puts the line inside every red dwarf's
       *     habitable zone and nowhere near a sun-like star's.
       *   - TIPPED. Uranus-like: on its side, so each pole spends half the
       *     year staring at the star and half in the dark. The poles
       *     swing between scorch and freeze; the equator, which sees a
       *     sunrise every day of the year, is the only stable place.
       * A locked world can be habitable well inside the normal zone (the
       * nightside is a heat sink), so the band starts at 0.55 of hzInner.
       * Desert and tundra worlds qualify too — the ring is the oasis.
       *
       * No draws on prng: the tipped roll is its own fork per planet. */
      var habitableGlobal = (aAU >= hzInner && aAU <= hzOuter &&
                             (type === 'terran' || type === 'ocean'));
      var solid = (type !== 'gasGiant' && type !== 'iceGiant');
      /* opts.noTwilight builds the system as it was before — the suite
       * uses it to prove nothing else moved. */
      var tw0 = !opts.noTwilight;
      var tidallyLocked = tw0 && solid && aAU < TIDAL_LOCK_AU * Math.cbrt(pre.massSol);
      var tipped = tw0 && solid && !tidallyLocked && base.fork('tipped-' + p).chance(TIPPED_CHANCE);
      var bandType = (type === 'terran' || type === 'ocean' || type === 'desert' || type === 'tundra');
      var habitableBand = null;
      if (tidallyLocked && bandType && aAU >= TWILIGHT_INNER * hzInner && aAU <= hzOuter) habitableBand = 'terminator';
      else if (tipped && bandType && aAU >= hzInner && aAU <= hzOuter) habitableBand = 'equator';
      else if (habitableGlobal) habitableBand = 'global';

      var planet = {
        id: 'b' + (id++), name: starName + ' ' + ROMAN[p],
        kind: 'planet', type: type, typeName: def.name,
        mass: massKg, radius: radiusFromMass(massKg, def.density),
        color: def.color, albedo: def.albedo,
        insolation: luminosity / (aAU * aAU),
        habitable: habitableBand !== null,
        habitableGlobal: habitableGlobal,
        habitableBand: habitableBand,
        tidallyLocked: tidallyLocked,
        tipped: tipped,
        atmosphere: makeAtmosphere(type, prng),
        composition: atmosphereComposition(type, flavRng),
        orbit: {
          parent: star.id, a: axes[p], e: ecc, inc: inc,
          lan: prng.angle(), argp: prng.angle(), m0: prng.angle()
        },
        children: []
      };
      star.children.push(planet);
      planets.push(planet);
    }

    /* --- moons --------------------------------------------------------- */
    for (var q = 0; q < planets.length; q++) {
      var pl = planets[q];
      var mrng = base.fork('moons-' + q);
      var isGiant = (pl.type === 'gasGiant' || pl.type === 'iceGiant');
      var nMoons = isGiant ? mrng.int(1, 5) : (mrng.chance(0.55) ? mrng.int(1, 2) : 0);

      var hill = hillRadius(pl.mass, star.mass, pl.orbit.a, pl.orbit.e);
      // Stay well inside the Hill sphere: beyond about half of it, orbits are
      // not stable against the star's tug over long timescales.
      var aMax = Math.min(hill * 0.40, pl.radius * 90);
      var aMin = pl.radius * 2.8;
      if (aMax <= aMin * 1.3) nMoons = 0;

      var moonA = aMin * mrng.range(1.0, 1.6);
      for (var m = 0; m < nMoons; m++) {
        if (moonA > aMax) break;
        var mDensity = mrng.range(2100, 3600);
        var mRadius = mrng.logRange(80, Math.min(2600, pl.radius * 0.42));
        var mMass = (4 / 3) * Math.PI * Math.pow(mRadius * 1000, 3) * mDensity;
        var mEcc = Math.min(0.05, Math.abs(mrng.gauss(0, 0.018)));
        // Keep apoapsis inside the safe zone even after eccentricity.
        if (moonA * (1 + mEcc) > aMax) break;

        pl.children.push({
          id: 'b' + (id++), name: pl.name + ' ' + LETTERS[m],
          kind: 'moon', type: 'moon',
          /* Small bodies do not hold onto air. Only the big ones get a
           * trace of it, which is enough to matter on a fast entry and not
           * enough to slow a parked orbit — the Titan case. */
          atmosphere: (mRadius > 1500 && mrng.chance(0.35))
            ? traceAtmosphere(mrng) : null,
          typeName: mrng.chance(0.25) ? 'Ice moon' : 'Rocky moon',
          mass: mMass, radius: mRadius,
          color: mrng.chance(0.25) ? '#cfe3ea' : '#8d8579',
          orbit: {
            parent: pl.id, a: moonA, e: mEcc,
            inc: Math.abs(mrng.gauss(0, 3.5)) * DEG,
            lan: mrng.angle(), argp: mrng.angle(), m0: mrng.angle()
          },
          children: []
        });
        moonA *= mrng.range(1.55, 2.4);
      }
    }

    /* --- space stations ------------------------------------------------- */
    /* Stations hang in near-circular orbits above the more interesting
     * worlds. They are on rails like everything else, so a docking approach
     * you plan today is still valid a thousand orbits from now. */
    var strng = base.fork('stations');
    var hosts = planets.slice().sort(function (x, y) {
      // Prefer habitable worlds, then giants (moons to mine), then the rest.
      // habitableGlobal, not habitable: twilight worlds get their ports
      // from their own substream after the pads, so this order — and with
      // it every station id — is what it was before they existed.
      var sx = (x.habitableGlobal ? 3 : 0) + (x.type === 'gasGiant' ? 2 : 0) + (x.children.length ? 1 : 0);
      var sy = (y.habitableGlobal ? 3 : 0) + (y.type === 'gasGiant' ? 2 : 0) + (y.children.length ? 1 : 0);
      if (sy !== sx) return sy - sx;
      return x.orbit.a - y.orbit.a; // stable tiebreak keeps this deterministic
    });
    var nStations = Math.min(hosts.length, strng.int(2, 4));
    /* How many worlds in this system anybody bothered to put a station
     * over is the most VISIBLE thing the settlement pressure controls —
     * development numbers are a readout, an empty sky is a feeling. So
     * pressure adds or removes a whole station here.
     *
     * The extra draw is taken only when the knob is off its default, which
     * is what keeps pressure 1.0 byte-identical to the generator this
     * replaced: same sequence, same systems. */
    var _p = Eco.SETTLEMENT.pressure;
    if (_p !== 1) {
      var _u = strng.range(0, 1);
      if (_p > 1 && _u < 0.45 * (_p - 1)) nStations++;
      if (_p < 1 && _u < 0.55 * (1 - _p)) nStations--;
      nStations = Math.max(1, Math.min(hosts.length, nStations));
    }
    for (var s = 0; s < nStations; s++) {
      var host = hosts[s];
      var hHill = hillRadius(host.mass, star.mass, host.orbit.a, host.orbit.e);
      var aStation = host.radius * strng.range(1.35, 4.5);
      if (aStation > hHill * 0.3) aStation = Math.max(host.radius * 1.15, hHill * 0.25);
      var stEcc = strng.range(0, 0.004);
      if (aStation * (1 - stEcc) < host.radius * 1.08) aStation = host.radius * 1.12;

      var stRadius = strng.range(0.6, 3.2) * STATION_SCALE;   // km
      host.children.push({
        id: 'b' + (id++),
        name: strng.pick(STATION_PRE) + ' ' + strng.pick(STATION_SUF),
        kind: 'station', type: 'station', typeName: 'Station',
        mass: strng.range(4e8, 9e9),   // real, but gravitationally irrelevant
        radius: stRadius,
        color: '#f2f7ff',
        docking: true,
        // How close, and how slow, counts as a successful docking approach.
        // Generous by real-world standards on purpose — this is a game, and
        // fumbling the last 50 m of a manual approach because the capture
        // envelope was modeled on the ISS's is not the difficulty we want.
        /* FLOORED, and the floor is the point. The envelope is four station
         * radii because that was generous when a station was kilometres
         * across; scaling it down with the hull would have made docking a
         * needle-threading exercise as a side effect of a drawing change,
         * which is not a difficulty anyone chose. See DOCK_CAPTURE_MIN. */
        dockCaptureRadius: Math.max(DOCK_CAPTURE_MIN, stRadius * 4),
        dockMaxSpeed: 0.006,   // 6 m/s relative
        orbit: {
          parent: host.id, a: aStation, e: stEcc,
          inc: strng.range(0, 6) * DEG,
          lan: strng.angle(), argp: strng.angle(), m0: strng.angle()
        },
        children: []
      });
    }

    /* --- second and third ports ------------------------------------------
     * A habitable world is a place people actually live, and one dock for a
     * whole planet reads as a diagram rather than a destination. Every
     * habitable world therefore gets AT LEAST two ports, and busy ones can
     * get a third — which is also what makes local traffic possible, since
     * a shuttle needs somewhere to shuttle to.
     *
     * This deliberately runs as its own named substream rather than being
     * folded into the block above. The stations generated before this point
     * come out of `fork('stations')` and are untouched by anything here, so
     * every port that existed in a given seed before today is still in the
     * same orbit around the same world with the same name. Adding ports is
     * additive; it does not rewrite anyone's system. */
    var por = base.fork('ports');
    var hostsNeedingMore = [];
    for (var hp = 0; hp < planets.length; hp++) {
      var cand = planets[hp];
      var have = cand.children.filter(isStation).length;
      /* The settlement chain's `fSettled` term — how many separate places
       * on one world are worth calling at. A frontier galaxy answers "one,
       * and be grateful"; a settled one puts a second city on a rock. */
      var want = cand.habitableGlobal ? (Eco.pressuredChance(por, 0.4) ? 3 : 2)
               : (have > 0 && Eco.pressuredChance(por, 0.45) ? 2 : have);
      if (want > have) hostsNeedingMore.push({ planet: cand, want: want, have: have });
    }
    /* If a system rolled no habitable world at all, make sure SOMETHING has
     * two ports, or there is nowhere for local traffic to run between and
     * the system reads as dead. */
    if (!hostsNeedingMore.length) {
      var fallback = null;
      for (var fb = 0; fb < planets.length; fb++) {
        if (planets[fb].children.filter(isStation).length === 1) { fallback = planets[fb]; break; }
      }
      if (fallback) hostsNeedingMore.push({ planet: fallback, want: 2, have: 1 });
    }

    for (var hm = 0; hm < hostsNeedingMore.length; hm++) {
      var entry = hostsNeedingMore[hm];
      var hostP = entry.planet;
      var used = hostP.children.filter(isStation).map(function (c) { return c.orbit.a; });
      for (var extra = entry.have; extra < entry.want; extra++) {
        var st = makeStation(hostP, star, por, used);
        if (!st) break;
        st.id = 'b' + (id++);
        hostP.children.push(st);
        used.push(st.orbit.a);
      }
    }

    /* --- surface starports -----------------------------------------------
     * The hard rule, and the reason MAX_SURFACE_G exists at the top of this
     * file: a port is only a port if a fully loaded ship can leave it. A
     * pad on a world whose gravity beats the drive is not a difficult
     * destination, it is a trap with a market attached — you would land,
     * trade, and then discover the game had quietly ended.
     *
     * So the gravity check comes first and nothing overrides it. Gas and
     * ice giants are excluded for the simpler reason that there is nothing
     * down there to land on. */
    var spr = base.fork('surface-ports');
    /* A separate, independently-seeded stream for the underground/open
     * decision. Keeping it off `spr` means adding this feature does not
     * consume an extra draw from the existing sequence, so every pad's
     * name, latitude, longitude and radius come out exactly as they did
     * before this feature existed — same seed, same systems, plus one
     * new fact about each pad. */
    var ugr = base.fork('underground-bays');
    var landable = [];
    for (var lp = 0; lp < planets.length; lp++) {
      collectLandable(planets[lp], landable);
      for (var lm = 0; lm < planets[lp].children.length; lm++) {
        collectLandable(planets[lp].children[lm], landable);
      }
    }
    for (var li = 0; li < landable.length; li++) {
      var world = landable[li];
      var wantPads = world.habitableGlobal ? (spr.chance(0.35) ? 2 : 1)
                   : (spr.chance(world.kind === 'moon' ? 0.30 : 0.38) ? 1 : 0);
      for (var pd = 0; pd < wantPads; pd++) {
        var padPort = makeSurfacePort(world, spr, pd, ugr);
        padPort.id = 'b' + (id++);
        world.children.push(padPort);
      }
    }

    /* --- twilight worlds: the ports the old rule did not give them -------
     * A world that is habitable only in its ring or band was not habitable
     * at all before 2026-10-19, so the blocks above gave it a lonely-rock
     * share of ports. Top it up to what a habitable world gets — two or
     * three stations, one or two pads — from its own substreams, AFTER
     * every existing id has been handed out. Same seed, same everything
     * that was there, plus the new ports at the end of the id list. */
    var twp = base.fork('twilight-ports');
    var twd = base.fork('twilight-pads');
    var twu = base.fork('twilight-underground');
    for (var tw = 0; tw < planets.length; tw++) {
      var tpl = planets[tw];
      if (!tpl.habitable || tpl.habitableGlobal) continue;
      var tOrbital = tpl.children.filter(function (c) { return isStation(c) && !c.surface; });
      var tHave = tOrbital.length;
      var tWant = Eco.pressuredChance(twp, 0.4) ? 3 : 2;
      var tUsed = tOrbital.map(function (c) { return c.orbit.a; });
      for (var tx = tHave; tx < tWant; tx++) {
        var tst = makeStation(tpl, star, twp, tUsed);
        if (!tst) break;
        tst.id = 'b' + (id++);
        tpl.children.push(tst);
        tUsed.push(tst.orbit.a);
      }
      /* Pads only if the world can be landed on at all — the gravity rule
       * still comes first. */
      var tLand = [];
      collectLandable(tpl, tLand);
      if (!tLand.length) continue;
      var tPads = tpl.children.filter(function (c) { return c.surface; }).length;
      var tPadWant = twd.chance(0.35) ? 2 : 1;
      for (var tq = tPads; tq < tPadWant; tq++) {
        var tPort = makeSurfacePort(tpl, twd, tq, twu, true);
        tPort.id = 'b' + (id++);
        tpl.children.push(tPort);
      }
    }

    /* NOBODY'S SYSTEM (2026-10-24). Astra: "not every star system has
     * anything in it but hydrogen for fuel to keep moving at the star or one
     * of the planets" - the no-man's land between the polities. The star,
     * its worlds, moons, rings and belts are generated exactly as they would
     * be (every stream above is forked, so nothing moves); then every port
     * built over or on them is taken away. No port means no market, no
     * traffic and no garrison below. Only a galaxy star nobody holds is
     * generated this way (Galaxy.systemOpts); a bare seed never is. */
    if (opts.empty) {
      var strip = function (b) {
        b.children = b.children.filter(function (c) { return !isStation(c); });
        b.children.forEach(strip);
      };
      strip(star);
    }

    /* MORE THAN ONE SUN (stage 3): after every id above, so the stars are
     * the last children of the root and nothing generated so far moves. */
    /* An exotic stands alone. Its companions would be the most interesting
     * thing in the sky (Sirius B is one), but the pairing rules are written
     * for main-sequence masses and light, and a giant split into two would
     * be two giants. A later stage, if it is wanted. */
    var mult = (opts.noMultiples || pre.exotic) ? null
      : multiplicityOf(seed, pre, axes.map(function (ak) { return ak / AU; }));
    var madeStars = applyMultiplicity(star, mult, starName);
    var companion = madeStars.filter(function (s) { return s.distant; })[0];
    if (companion && !opts.noCompanionWorlds) {
      buildCompanionWorlds(companion, star, null, base.fork('companion-worlds'));
    }

    var sys = finalize({
      root: star, seed: seed, seedHash: base.seed,
      name: starName,
      frostLine: frostAU * AU, hzInner: hzInner * AU, hzOuter: hzOuter * AU
    });

    buildRotations(sys, base);
    /* After the spin (a field's strength reads the day length), in its own
     * substream, so nothing already generated moves. opts.noMagnetosphere
     * leaves every world's field out, for the suite to prove exactly that. */
    if (!opts.noMagnetosphere) buildMagnetospheres(sys, base);
    settleTwilightPads(sys);
    /* After the twilight fold (which decides where in its band a pad may
     * stand) and before anything reads a pad's position - the survey's
     * mining provinces, the economy, the traffic. No draws. opts.noInland
     * turns it off, for the suite to prove a dry pad is left bit for bit
     * where it was and that nothing else in the system moved. */
    if (!opts.noInland) placeInland(sys);
    /* And the pads that had nowhere dry to go become sea platforms
     * (2026-11-02) - straight after, for the same reason: before anything
     * reads where a port is or what kind it is. No draws. opts.noSea turns
     * it off, for the suite to prove nothing else in the system moved. */
    if (!opts.noInland && !opts.noSea) makeSeaPlatforms(sys);
    /* Rings and belts (2026-10-15). Their own substreams, forked off the
     * seed, so nothing generated before or after them moves — and after the
     * rotations, because a ring lies in its planet's equator. Read at call
     * time rather than at load, so a suite can turn them off with
     * opts.noRings and prove the rest of the system is untouched. */
    var Rg = global.Rings || (typeof require !== 'undefined' ? require('./rings.js') : null);
    if (Rg && !opts.noRings) Rg.build(sys, base);
    else sys.belts = [];
    /* A magnetar's remnant belt (rings.js debris): the supernova's metal,
     * out where the dose is a working hazard rather than a wall. Its own
     * fork; after every belt above, so none of them moves. */
    if (Rg && !opts.noRings && pre.exotic === 'mag' && Rg.debris) Rg.debris(sys, base, 'mag');
    buildFactions(sys, base, opts);
    buildEconomy(sys, base);
    buildGovernment(sys, base, opts);
    /* Reads violence/corruption/pirateHeld/government, all just set above,
     * and nothing after this point reads what it writes — safe to run
     * anywhere downstream of buildGovernment. Own substream, no draws
     * taken from anything else. */
    buildFlavor(sys, base);
    /* Nobody's system: nobody's flag, nobody's law - the same answer the
     * deep-space drop-out gives (interstellarSystem), because it is the
     * same fact. Marked `empty` so the chart, the HUD and the market can
     * ask rather than infer it from an empty port list. */
    if (opts.empty) {
      sys.empty = true;
      sys.factions = [];
      sys.factionById = { outlaw: sys.outlaw };
      sys.government = { id: 'none', name: 'unclaimed', crime: 100 };
      sys.violence = 0;
      sys.corruption = 0;
      sys.crimeScore = 100;
      sys.pirateHeld = false;
      sys.development = 0;
      sys.systemNote = 'Nobody holds this system. No port, no market, no law - hydrogen for the taking, at the star' +
        (sys.bodies.some(function (b) { return b.type === 'gasGiant' || b.type === 'iceGiant'; }) ? ' and the giants' : '') + '.';
      if (pre.exotic === 'mag') sys.systemNote = MAGNETAR_NOTE;
    }
    buildTraffic(sys, base);
    buildPatrols(sys, base);
    /* The Syndicate's heavies — after every patrol exists, so no id or draw
     * in buildPatrols moves. Police-kind, so nothing below that looks for a
     * naval garrison can mistake one for it. */
    buildSyndicateHeavies(sys, base);
    /* Licensed reprocessing. AFTER the patrols, because the licence is
     * granted on a naval garrison being here and the garrison is the last
     * thing decided. Consumes no rng draws — see Economy.licenseMilitaryFuel
     * — so it is purely additive to every seed that predates it. */
    Eco.licenseMilitaryFuel(sys);
    /* And where the fleet keeps a garrison, it keeps a carrier — read off
     * the patrols buildPatrols just laid down rather than re-deciding it.
     * No rng, same as the licence above. */
    Eco.siteFleetCarrier(sys);
    buildContraband(sys, base);
    /* After the black markets, because that is what a runner comes for. */
    buildRunners(sys, base);
    buildPortDressing(sys, base);
    /* Farms and liveries, 2026-09-22. Both read state everything above has
     * already fixed — who holds the system, where the navy is based, which
     * pads have vines — and neither draws a number, so both are additive to
     * every seed. See Economy.plantFarms and stampLiveries below. */
    if (Eco.plantFarms) Eco.plantFarms(sys);
    stampLiveries(sys);
    /* And the plants over the giants act on what they were just stamped as:
     * skimmers scoop hydrogen, navy and Syndicate refineries press milfuel. */
    if (Eco.runGiantPlants) Eco.runGiantPlants(sys);
    /* Chips last of the production passes: what buys them is read off what
     * every port has ended up making. */
    if (Eco.chipsBought) (sys.ports || []).forEach(Eco.chipsBought);
    /* The installations nobody lists (2026-11-10). Last but one, so the
     * site is a port by the time the signatures run over it, and late
     * enough that every id, orbit, market and timetable above it is the
     * one an older seed produced. Its own substream; opts.noBlackSites
     * leaves it out and the suite proves nothing else moves. */
    if (!opts.noBlackSites) buildBlackSites(sys, base, opts);
    /* Every port's signature — a major and a minor each way, the rest
     * near list price (Economy.signature, 2026-11-02). Last of the market
     * passes, because every pass above rewrites rows. No draws. */
    if (Eco.applySignatures) Eco.applySignatures(sys);
    /* Who buys motors, ship parts and munitions, after the signatures so no
     * price that was here before moves (Economy.worksWanted). */
    if (Eco.worksWanted) (sys.ports || []).forEach(function (p) { if ((sys.blackSites || []).indexOf(p) < 0) Eco.worksWanted(p); });
    /* Off-screen raids (aggression.js): last, reading the pirates and the
     * timetable, drawing nothing. */
    attachRaids(sys);
    /* Two hulls with an arrangement (rendezvous.js). After the patrols,
     * which it reads, and after the markets, which it does not touch. */
    attachRendezvous(sys, opts);
    /* The companion's living moon gets its ports last of all, the way a
     * dig's does, so every market and timetable above is the one an older
     * seed produced. And its notes, which buildFlavor gives planets only. */
    var cMoon = sys.byId && sys.byId.b0c2;
    if (cMoon) {
      var cr = base.fork('companion-flavor');
      cMoon.lifeNote = lifeNote(sys, cr);
      cMoon.cultureNote = cultureNote(sys, cr);
      attachCompanionPorts(sys, opts);
    }
    /* And the resorts, last of everything: a postcard world gets its second
     * ground port (worlds worth visiting, slice 3). */
    attachResortPads(sys, opts);
    /* And the microchip fab (2026-12-25), last for the resorts' reason. */
    if (!opts.noFab) attachFab(sys);
    /* And the four works that eat what it makes and what the mines dig
     * (2026-12-26), after it for the same reason again. */
    if (!opts.noWorks) attachWorks(sys, opts);
    /* The FTL link buoy (2026-12-29). HERE because every port exists by now,
     * the fab last of them, so the main port it stands over is settled; and
     * before the three passes below, which take the ports with markets and
     * must find the lists they found before. NOT A PORT: it never enters
     * sys.ports and never passes through attachPort or settleLatePorts, so
     * no lane, worker, escort, market or timetable can come to depend on
     * it, and its draws are a fork of their own. opts.noBuoy leaves it out,
     * which is how the suite proves nothing else moved (linkbuoy.test.js
     * compares every system whole with and without it) and how the wars
     * build the galaxy they always built. */
    attachLinkBuoy(sys, base, opts);
    /* Traffic between the worlds and out past them (2026-11-22), after
     * every port exists. Neither touches sys.traffic, a market, a berth or
     * any earlier draw: lanes draw nothing, workers draw from their own
     * fork. opts.noLanes / opts.noWorkers leave them out. */
    if (!opts.noLanes) buildLanes(sys);
    if (!opts.noWorkers) buildWorkers(sys, base);
    if (!opts.noEscorts) buildEscorts(sys, base);
    /* The cloud the system formed from, on everything the survey can be
     * pointed at - a belt and a ring are asked for their ore with no system
     * in hand (Survey.beltDeposits, ringDeposits). No draws. */
    stampMetallicity(sys, pre);
    /* The sea terminals off the land cities (2026-12-29). After the lanes,
     * the workers and the escorts as well as every port: each of those
     * walks the port list, and a port added under them would hand an old
     * system's working ships to different berths. Its own streams. */
    attachSeaTerminals(sys, opts);
    return sys;
  }

  /* ---- OFF-SCREEN RAIDS (2026-10-31) --------------------------------------
   * Astra: fights where you are, and "off-screen as news" everywhere else.
   * A system with pirates in it loses a share of its deliveries to them:
   * the odds rise with crime and in a pirate band's own space, and are nil
   * where nobody raids. Set on each scheduled delivery as raidP, with the
   * key economy.js hashes per arrival (Economy.raidedArrival). Syndicate
   * runners are not robbed (the bands are the Syndicate's), nor your own
   * lines. No rng: every seed's draws are what they were. */
  function raidOdds(sys) {
    var pirates = (sys.patrols || []).filter(function (p) { return p.kind === 'pirate'; }).length;
    if (!pirates) return 0;
    var crime = sys.crimeScore === undefined ? 40 : sys.crimeScore;
    var p = 0.02 + 0.10 * crime / 100 + ((sys.pirateHeld || sys.heldBy === 'pirate') ? 0.05 : 0);
    return Math.min(0.18, p);
  }
  /* An unremarkable hull: nothing about a ship on this errand should
   * draw the eye, which is the point of using one. */
  var MEET_CLASS = { cls: 'shuttle', size: 0.052, color: '#9ad8c0',
                     accel: 0.0160, label: 'light freighter' };

  /* ---- A STANDING ARRANGEMENT (2026-11-12) --------------------------------
   * Astra asked for NPC ships that trade with each other.
   *
   * Two hulls, out of two different berths, that are both somewhere else
   * on the same afternoon - a long way out, around a body with no dock on
   * it, holding station a couple of thousand kilometres apart for eight
   * hours and then going home.
   *
   * THERE IS NO NEW MACHINERY HERE, and that surprised me. I had this
   * costed as a new rail type Sim would have to learn. It is not: a
   * traffic route's endpoints are resolved as `sys.byId[...]`, which is
   * any body and not only a port, and `trafficCore` already flies cruise
   * out, long layover, cruise back on a period. Measured before writing a
   * line of this: two routes to the same moon with the same t0 put their
   * hulls 2,300 km apart and HOLDING for the whole layover. That is a
   * rendezvous, and the engine has been able to fly one all along.
   *
   * THEY GO IN `patrols`, NOT `traffic`. A traffic route is an economic
   * fact - its arrivals are deliveries, and the market reads them off the
   * timetable. These two are not delivering anything to a moon. A patrol
   * is a hull that flies a route and settles no books, which is exactly
   * what this is.
   *
   * WHAT IS IN THE HOLD IS NOT DECIDED HERE. The arrangement is permanent
   * - these two outfits meet on a schedule, which is how an arrangement
   * works - but what moves on any given afternoon is a window thing, and
   * rendezvous.js decides it from the seed Astra chose: the galaxy, the
   * system, the window, and the hull that came in ahead of the window.
   *
   * Own substream, like everything added after the fact, and
   * `opts.noRendezvous` leaves it out so the suite can prove nothing else
   * moved. */
  var MEET_LAYOVER = [6 * 3600, 11 * 3600];
  /* How far out they are willing to go, as a one-way cruise. Far enough
   * that nobody is passing; near enough that this is a habit rather than
   * an expedition. */
  var MEET_REACH = 1.5 * 86400;

  function attachRendezvous(sys, opts) {
    sys.rendezvous = null;
    if (opts && opts.noRendezvous) return;
    if (!sys.patrols) return;
    var ports = (sys.ports || []).filter(function (p) { return p.market && !p.classified; });
    if (ports.length < 2) return;

    var rr = new RNG('rendezvous|' + sys.seed);

    /* SOMEWHERE WITH NOBODY ON IT. A body that hosts a port is a place
     * with a harbour master and a traffic log, which is the opposite of
     * what these two want. Outermost first: the further out, the longer
     * anybody else would have to come to look. */
    var hosted = {};
    ports.forEach(function (p) {
      var h = p.orbit && p.orbit.parent;
      if (h) hosted[h] = true;
      if (p.parentBody && p.parentBody.id) hosted[p.parentBody.id] = true;
    });
    var quiet = (sys.bodies || []).filter(function (b) {
      if (b.kind !== 'moon' && b.kind !== 'planet') return false;
      return !hosted[b.id];
    });
    if (!quiet.length) return;
    quiet.sort(function (a, b) {
      return radiusAbout(b, sys.root, sys) - radiusAbout(a, sys.root, sys);
    });

    /* Two berths, and by preference two FLAGS - an arrangement between two
     * outfits under one government is a logistics decision, and an
     * arrangement across a border is a story. */
    var a = rr.pick(ports);
    var cross = ports.filter(function (p) { return p !== a && p.faction !== a.faction; });
    var b = cross.length ? rr.pick(cross) : rr.pick(ports.filter(function (p) { return p !== a; }));
    if (!b) return;

    var spec = { cls: 'shuttle', accel: MEET_CLASS.accel,
                 size: MEET_CLASS.size,
                 color: '#9ad8c0',
                 label: MEET_CLASS.label };

    var id0 = 'rv-' + sys.seed + '-a', id1 = 'rv-' + sys.seed + '-b';
    var lay = rr.range(MEET_LAYOVER[0], MEET_LAYOVER[1]);

    /* The furthest quiet body both of them can reach inside the reach
     * below. quiet[] is already outermost-first, so the first that fits
     * is the best that fits. */
    var where = null, ra = null, rb = null;
    for (var qi = 0; qi < quiet.length; qi++) {
      var ca = patrolRoute(id0, '', spec, a, quiet[qi], sys, rr, 0);
      var cb = patrolRoute(id1, '', spec, b, quiet[qi], sys, rr, 0);
      if (Math.max(ca.cruise, cb.cruise) > MEET_REACH) continue;
      if (!alongside(ca, cb, quiet[qi], sys, lay)) continue;
      where = quiet[qi]; ra = ca; rb = cb;
      break;
    }
    if (!where) return;

    /* THE SAME AFTERNOON, which is the only thing that makes it a
     * meeting, and a period that can actually contain one: out, sit,
     * back, sit, on the longer of the two legs. A period picked freely
     * cannot hold a round trip, and seven of fifteen pairs never managed
     * to be alongside at all until this was worked out rather than
     * chosen. */
    var period = 2 * (Math.max(ra.cruise, rb.cruise) + lay);
    var t0 = rr.range(0, period);
    ra.layover = rb.layover = lay;
    ra.period = rb.period = period;
    /* Her cruise is her own - they come from different berths - so the
     * one with the shorter run leaves later. t0 is the hour they are
     * both alongside, worked back. */
    ra.t0 = t0 - ra.cruise;
    rb.t0 = t0 - rb.cruise;

    var nm = new RNG('rendezvous-names|' + sys.seed);
    sys.patrols.push(meetHull(id0, ra, a, nm));
    sys.patrols.push(meetHull(id1, rb, b, nm));
    sys.rendezvous = {
      at: where.id, atName: where.name,
      a: id0, b: id1, fromA: a.id, fromB: b.id,
      t0: t0, layover: lay, period: period,
      cross: a.faction !== b.faction
    };
  }

  /* Would these two actually be within sight of each other out there?
   * Asked of Sim, because Sim is what decides it. With no Sim to ask -
   * which cannot happen at runtime, since a system is generated long
   * after every script has loaded - the answer is yes, and the pair is
   * no worse than it was before this check existed. */
  var MEET_APART = 30000;        // km, and they hold it to the kilometre
  function alongside(ca, cb, where, sys, lay) {
    var S = global.Sim;
    if (!S || !S.trafficState || !V) return true;
    /* Their own schedule, just long enough to ask the question. */
    var period = 2 * (Math.max(ca.cruise, cb.cruise) + lay);
    var save = [ca.layover, cb.layover, ca.period, cb.period, ca.t0, cb.t0];
    ca.layover = cb.layover = lay;
    ca.period = cb.period = period;
    ca.t0 = -ca.cruise; cb.t0 = -cb.cruise;
    var ok = false;
    try {
      var a = S.trafficState(ca, sys, lay * 0.5);
      var b = S.trafficState(cb, sys, lay * 0.5);
      ok = !!(a && b && a.phase === 'moored' && b.phase === 'moored' &&
              V.dist(a.pos, b.pos) <= MEET_APART);
    } catch (e) { ok = false; }
    ca.layover = save[0]; cb.layover = save[1];
    ca.period = save[2]; cb.period = save[3];
    ca.t0 = save[4]; cb.t0 = save[5];
    return ok;
  }

  function meetHull(id, route, home, nm) {
    route.name = nm.pick(LINE_NAMES) + ' ' +
                 nm.pick(HULL_NAMES);
    return {
      id: id, kind: 'meet', faction: home.faction || null,
      name: route.name, className: route.className, color: route.color,
      size: route.size, accel: 0.012, homePort: home.id,
      rail: { type: 'route', route: route }
    };
  }

  function attachRaids(sys) {
    var p = raidOdds(sys);
    sys.raidOdds = p;
    if (!(p > 0)) return;
    (sys.traffic || []).forEach(function (r) { raidRoute(sys, r, p); });
  }
  /* One route's deliveries, marked with the system's odds. Split out so a
   * port added after generation (a world's dig, a companion moon's port, a
   * resort) has its ships raided like everyone else's. No rng. */
  function raidRoute(sys, r, p) {
    if (!(p > 0) || r.runner || r.oneWay || r.playerPort || r.feeder) return;
    var A = sys.byId[r.from], B = sys.byId[r.to];
    [[B, r.cruise, 0], [A, 2 * r.cruise + r.layover, 1]].forEach(function (leg) {
      var port = leg[0];
      if (!port || !port.market || !port.market.inbound) return;
      port.market.inbound.forEach(function (d) {
        if (d.route || d.t0 !== r.t0 || d.cruise !== leg[1] || d.period !== r.period) return;
        d.route = r.id; d.leg = leg[2];
        d.raidKey = 'raid|' + (sys.seed || '') + '|' + r.id + '|' + leg[2];
        d.raidP = p;
      });
    });
  }

  /* ---- WHOSE BUILDING IS IT (2026-09-22) ---------------------------------
   * The 22-09 art comes in three liveries of the same buildings — civilian,
   * navy and Syndicate — and render.js picks by `port.livery`. Decided here
   * rather than in render.js because it is a fact about the port, and the
   * renderer is not where facts about ports are made.
   *
   *   syn   the Syndicate holds the system, or the port flies its flag
   *   navy  a naval garrison is BASED here (a cutter passing through a
   *         hold is not a base) and the port belongs to the garrison's
   *         faction; plus any carrier, which is the navy by definition
   *   civ   everything else
   *
   * `siteKind` is the other half: what sort of ground port the building on
   * a planet is. A farm by its crop; on an ICE WORLD, where volatiles are
   * harvested, a runway port by what the port does — REFI for harvesting,
   * INDU for heavy industry, PASS for passengers. Those runway models are
   * still being made (Astra, 22-09: "build the hooks ... we're going to be
   * replacing it with the final versions"), and render.js falls back to the
   * city port until a runway-refi-*, runway-indu-* or runway-pass-* file is
   * in the library. No rng anywhere in this function. */
  var RUNWAY_BY_ROLE = {
    shipyard: 'indu', mining: 'indu', reprocessing: 'indu', milfuel: 'indu',
    /* Only a highport is a passenger port. An ordinary port on an ice world
     * is there for the ice, which is the point of the REFI default. */
    highport: 'pass'
  };
  var SKIMMER_SHARE = 0.65;         // of the plants over a giant
  /* THE SMALLEST A STATION IS THAT TAKES THE LARGEST SHIPS. Astra's decisions:
   * a navy yard big enough that the Carrier does not touch its doorway
   * (2026-12-25), and then the smallest of every type to suit the largest
   * ships there are now (2026-12-26). The Crawler is left out: she is not
   * meant to dock.
   *
   * A station's radius is drawn from 1.26 km up and its doors and bays are cut
   * to that scale, while the Carrier is 275 m long and 92 high at every one.
   * Three kinds of port take ships of her size (Combat.takesXL). Each was
   * ridden in and out of every 50 m of radius, by the Carrier, the Capital, the
   * Meridian and the Leviathan, until all four fly straight into an L berth of
   * its own doors and touch nothing:
   *
   *   navy yards       clear from 1.6 km.  She was in the metal for up to 8 s.
   *   Syndicate yards  clear from 1.82.    For up to 14 s.
   *   civil yards      from 2.26. Below it she fitted no bay on the outside of
   *                    a medium or a large one, and was taken deeper in by a
   *                    lift, and touched on the way at most sizes past 1.7.
   *   highports        from 1.80. A large spine has no bay for her below it, a
   *                    medium one below 1.45, the cylinders below 1.35 to 1.40;
   *                    a ring and a cradle take her at any size. One number for
   *                    all of them: which a highport is, is the model's business.
   *   fleet carriers   any size. The mouth of the smallest is 227 m across.
   *
   * Every other type is too small a business for ships that size, by its role
   * and not its radius; the largest it takes (the Tanker, the Long Haul, the
   * Cutter, the Peregrine) are clear of the smallest there is, 0.74 km.
   *
   * Raised here, where what a port is and whose is first known, and not drawn
   * again: every other station, and every larger one, is what it was. */
  var STATION_MIN = {               // km
    shipyard: { civ: 2.30, syn: 1.85, navy: 1.65 },
    highport: { civ: 1.85, syn: 1.85, navy: 1.85 }
  };
  function leastRadius(port, table) {
    var role = port && !port.surface && !port.seaPlatform && !port.underground && port.market && port.market.role;
    var by = role ? (table || STATION_MIN)[role] : null;
    return (by && by[port.livery || 'civ']) || 0;
  }
  function growToLeast(p) {
    var least = leastRadius(p);
    if (!(p.radius < least)) return;
    p.dealtRadius = p.radius;       // for universe-pin.test.js: grown on purpose, not moved
    p.radius = least;
    p.dockCaptureRadius = Math.max(p.dockCaptureRadius || 0, least * 4);
  }
  function stampLiveries(sys) { (sys.ports || []).forEach(function (p) { stampLivery(sys, p); }); }
  function stampLivery(sys, p) {
    var garrison = null;
    for (var i = 0; i < (sys.patrols || []).length; i++) {
      var pt = sys.patrols[i];
      if (pt.kind === 'navy' && !pt.passing) { garrison = pt; break; }
    }
    var role = p.market && p.market.role;
    var liv = 'civ';
    if (sys.heldBy === 'syndicate' || p.faction === 'outlaw') liv = 'syn';
    else if (role === 'carrier') liv = 'navy';
    /* A milfuel factory wears its LICENSOR's colours (2026-09-25): the
     * building is the navy refinery, and it is the navy's unless the
     * licence is the Syndicate's — which outside a hold means their
     * flagship is standing over the system. Read, not decided: the
     * licence was granted by Economy.licenseMilitaryFuel above. */
    else if (role === 'milfuel') {
      liv = (Eco.milfuelLicensor && Eco.milfuelLicensor(sys) === 'syndicate') ? 'syn' : 'navy';
    }
    else if (garrison && p.faction && p.faction === garrison.faction) liv = 'navy';
    p.livery = liv;
    growToLeast(p);

    /* SKIMMER OR REFINERY, over a giant. Astra, 24-09: "There should be
     * more skimmers than refineries." A hash, so the same port is the same
     * plant forever, and render.js and the economy read this one answer. */
    p.plant = null;
    if (role === 'refinery') {
      var hp = (RNG.hashString('giantplant|' + p.id) % 1000) / 1000;
      p.plant = hp < SKIMMER_SHARE ? 'skimmer' : 'refinery';
    }

    var site = null;
    /* A platform is its own site: the crop under its domes changes the
     * market, not the building. */
    if (p.surface && !p.underground && !p.seaPlatform) {
      if (p.crop) site = 'farm';
      else if (p.parentBody && p.parentBody.type === 'iceball') site = 'runway-' + (RUNWAY_BY_ROLE[role] || 'refi');
    }
    p.siteKind = site;
  }

  /* --- interstellar space -------------------------------------------------
   * Where a ship lands when it is torn out of a corridor between two stars.
   *
   * The obvious way to build this would have been a special "no bodies"
   * locale and a pile of branches through the sim and the renderer to keep
   * dominantBody, localVertical, the attitude ladder, the radar and the
   * trajectory plotter from dividing by a universe that is not there. That
   * would have been a lot of code whose only job was to describe an absence.
   *
   * So it is not built that way. An interstellar locale is an ORDINARY
   * system, finalized by the ordinary function, containing exactly one body:
   * the nearer of the two stars, with no planets, and the ship sitting about
   * a light year away from it. Nothing in the engine needs to know anything
   * new. Gravity at that range is around 1e-13 m/s^2, so the physics is free
   * flight because it genuinely IS free flight rather than because a flag
   * said so; the star draws as a marker ring because it is under two pixels;
   * dominantBody still answers, so the ladder and the compass still work.
   *
   * And "limp to the nearer star" stops being a figure of speech. It is
   * right there, the only thing in the sky, and the reserve you were granted
   * is exactly enough to reach it.
   *
   * The star is built from starPreview, which is the same draw generateSystem
   * makes, so the sun you are looking at from out here is bit-for-bit the sun
   * you will be orbiting when you arrive. */
  function interstellarSystem(star, opts) {
    opts = opts || {};
    var pre = starPreview(star.seed);
    var sun = {
      id: 'b0', name: pre.name, kind: 'star', type: pre.cls,
      mass: pre.mass, radius: pre.radius, color: pre.color, temp: pre.temp,
      luminosity: pre.luminosity, orbit: null, children: []
    };
    if (pre.exotic) { sun.exotic = pre.exotic; sun.exoticLabel = pre.exoticLabel; }
    stampVariant(sun, pre);
    sun.metallicity = pre.metallicity;

    var sys = finalize({
      root: sun, seed: star.seed, seedHash: new RNG(star.seed).seed,
      name: opts.name || ('deep space — ' + pre.name + ' approach'),
      /* Marked so the few places that genuinely care — the star map, the
       * market screen, anything that wants to say "there is nothing here" —
       * can ask rather than infer it from an empty port list. */
      interstellar: true,
      hostStar: star,
      frostLine: 0, hzInner: 0, hzOuter: 0
    });

    sys.ports = [];
    sys.traffic = [];
    sys.patrols = [];
    sys.factions = [];
    sys.factionById = { outlaw: OUTLAW };
    sys.outlaw = OUTLAW;
    /* No government reaches out here, which is the entire point of it as a
     * place to conduct a robbery. Crime score 100 is not flavour — the
     * contraband and police-scan code reads this number, and out here the
     * honest answer is that nobody is coming. */
    sys.government = { id: 'none', name: 'no jurisdiction', crime: 100 };
    sys.crimeScore = 100;
    sys.development = 0;
    return sys;
  }

  /* --- what a port looks like up close ------------------------------------
   * Signage, approach lighting and the buildings clustered round the
   * entrance. This is DATA, not drawing: the renderer decides how to paint
   * it, and this decides what is there — which is the same split the
   * atmosphere work used, and for the same reason. A port's dressing has to
   * be identical every time you visit it, so it belongs to the generator
   * with everything else the seed decides.
   *
   * Runs LAST, in its own substream, for two reasons. The obvious one is the
   * discipline every other late addition here follows: a fresh fork cannot
   * perturb a single planet, moon, station or patrol that already existed.
   * The less obvious one is that it needs the economy to have happened
   * already — the whole point of the signage is that it tells the truth
   * about the place. A reprocessing plant advertises waste disposal because
   * it really does take waste; a mining colony advertises ore because ore is
   * what it actually ships. Dressing generated before the roles existed
   * could only have said something generic. */

  var SIGN_GENERIC = [
    'ARRIVALS', 'CUSTOMS', 'BONDED STORAGE', 'CREW HIRING',
    'FUEL — HYDROGEN', 'BERTH ENQUIRIES', 'NO LOITERING',
    'MEDICAL ON CALL', 'SHIP REPAIRS'
  ];
  var SIGN_MOOD = [
    'MIND THE STEP DOWN', 'REPORT ALL LEAKS', 'THIS PORT NEVER CLOSES',
    'WELCOME BACK', 'DECLARE EVERYTHING', 'SAFE APPROACHES SINCE Y0'
  ];
  /* Board colours: the tired palette of somewhere that has been lit for a
   * long time. Nothing here is a pure hue — a saturated primary reads as a
   * UI element rather than as a sign on a building. */
  var SIGN_INK = ['#ffcf6b', '#ff8f5a', '#6fd8ff', '#b6ff8f', '#ff7ba8', '#e6e0c8'];

  function biggestExport(port) {
    var mkt = port.market;
    if (!mkt || !mkt.rows) return null;
    var best = null, bestScore = 0;
    for (var cid in mkt.rows) {
      var row = mkt.rows[cid];
      if (!row || !(row.prod > 0)) continue;
      var surplus = row.prod - (row.cons || 0);
      if (surplus > bestScore) { bestScore = surplus; best = cid; }
    }
    if (!best) return null;
    var good = Eco.BY_ID[best];
    return good ? good.name : null;
  }

  /* The role id lives on the MARKET, not on the port — `port.market.role`
   * — and economy.js keeps its own id lookup private, exporting only the
   * PORT_ROLES list. Both worth stating, because guessing either one wrong
   * fails silently: signage would simply come out generic everywhere and
   * look like a styling choice rather than a bug. */
  function portRole(port) {
    var id = port.market && port.market.role;
    if (!id || !Eco.PORT_ROLES) return null;
    for (var i = 0; i < Eco.PORT_ROLES.length; i++) {
      if (Eco.PORT_ROLES[i].id === id) return Eco.PORT_ROLES[i];
    }
    return null;
  }

  function portSigns(port, rng) {
    var out = [];
    var role = portRole(port);

    /* The one that says what this place is for. A port that reprocesses
     * waste says so in letters you can read on approach, because that is
     * the single most useful thing to know about it from outside. */
    if (role && role.wasteSink) {
      out.push({ text: 'REPROCESSING — WASTE ACCEPTED', kind: 'role' });
    } else if (role && role.milfuelPlant) {
      /* A milfuel factory takes both feeds (2026-09-25) and the board says
       * so — the drums you were paid to haul are welcome here. No draw, so
       * the signs after it are the same boards they always were. */
      out.push({ text: 'MILFUEL WORKS — WASTE & ISOTOPES ACCEPTED', kind: 'role' });
    } else if (role && role.chipFab) {
      out.push({ text: 'MICROCHIPS — ZERO-G FABS', kind: 'role' });
    } else if (role && role.sign) {
      out.push({ text: role.sign, kind: 'role' });
    } else {
      var exp = biggestExport(port);
      if (exp) out.push({ text: exp.toUpperCase() + ' — BULK RATES', kind: 'role' });
    }

    out.push({ text: port.name.toUpperCase(), kind: 'name' });
    out.push({ text: rng.pick(SIGN_GENERIC), kind: 'generic' });
    if (rng.chance(0.55)) out.push({ text: rng.pick(SIGN_MOOD), kind: 'mood' });

    /* Placement. `u` is the bearing around the pad, `r` how far out in pad
     * radii, `h` how high. Boards face the approach, so they cluster on the
     * side you come in from rather than ringing the place evenly. */
    for (var i = 0; i < out.length; i++) {
      var s = out[i];
      s.u = rng.range(-1.1, 1.1) + (i * 0.7);
      s.r = rng.range(1.15, 1.9);
      /* Height of the POST, then the board on top of it. Same pad-radii
       * units as the town, and sized like signage rather than like
       * architecture: a board 25 m across on a 10 m post. */
      s.h = rng.range(0.04, 0.13);
      s.w = rng.range(0.10, 0.26);
      s.tall = rng.range(0.025, 0.055);
      s.ink = rng.pick(SIGN_INK);
      s.lit = rng.chance(0.82);          // a few boards are always dead
      s.flicker = s.lit && rng.chance(0.18);
    }
    return out;
  }

  function portBlocks(port, host, rng) {
    /* How much town there is, driven by the world's DEVELOPMENT — the
     * economy's `dev`, which is this game's tech level under another name
     * (0.02 on a molten rock nobody chose to live on, up past 0.9 on a
     * settled habitable world). A frontier landing strip gets a handful of
     * sheds; a core world gets a skyline. Reading it off the economy rather
     * than inventing a second scale means the view out of the canopy and
     * the prices in the market cannot tell you different stories about the
     * same place.
     *
     * Falls back to the habitable flag when a port somehow has no market
     * yet, so this can never be the thing that breaks generation. */
    var dev = (port.market && typeof port.market.dev === 'number')
      ? port.market.dev
      : (host && host.habitable ? 0.7 : 0.25);
    var base = Math.round(2 + dev * dev * 34);   // ~2 sheds to ~36 blocks
    base += rng.int(-1, 2);
    /* The ROLLED flag: a sea platform (makeSeaPlatforms) has no town to
     * draw, but the stream this runs on is shared by every port in the
     * system, so its draws must be the ones the roll would have taken. */
    if (port.underground || port.seaRolledUnderground) base = Math.max(2, Math.round(base * 0.45));
    base = Math.max(1, base);
    var out = [];
    /* Development buys height and reach as well as count — a rich world
     * builds up and sprawls out, a poor one is a few low sheds pressed
     * against the pad. Without this the difference between a frontier
     * strip and a core world would only be how many identical boxes there
     * were, which reads as density rather than as wealth.
     *
     * SIZES ARE IN PAD RADII, and getting that wrong is very visible. The
     * first pass used footprints of half a pad radius and heights over a
     * whole one — on a typical 1 km pad that is a city of kilometre-high
     * towers, and on screen it read as slabs floating beside the port
     * rather than as a town beside it. A 0.05 footprint is about 50 m,
     * which is a building; a 0.25 height is a tower block. */
    var tall = 0.35 + dev * 1.1;
    /* Kept TIGHT around the apron. Spread over four or five pad radii the
     * town stopped reading as a town at all — from any distance where you
     * could see the whole port it was a scatter of unrelated dots across
     * the landscape, with nothing to say they belonged to the pad. A
     * settlement pressed up against the edge of the field reads as a
     * settlement immediately, and it is also what a port town actually
     * is. */
    var reach = 1.5 + dev * 1.5;
    for (var i = 0; i < base; i++) {
      out.push({
        u: rng.angle(),
        r: rng.range(1.18, reach),         // pad radii from the centre
        w: rng.range(0.035, 0.13),
        d: rng.range(0.035, 0.13),
        h: rng.range(0.03, 0.22) * tall,
        /* Lit windows, and how many. Same idea as the liner's habitation
         * modules — a building with people in it reads completely
         * differently from a box. */
        windows: rng.range(0.15, 0.9),
        warm: rng.chance(0.7)
      });
    }
    return out;
  }

  /* Greenhouse domes.
   *
   * A colony on a world nobody can breathe on has to make its own air, and
   * the thing that does it is a garden under glass. So every port town gets
   * a few — more of them, and bigger, where the air outside is worse, which
   * makes them read as infrastructure rather than as decoration: an airless
   * rock is half greenhouse, a garden world has one for show.
   *
   * They sit in the inner ring of the town, because the one building nobody
   * puts on the outskirts is the one making the oxygen. */
  function portDomes(port, world, rng) {
    var out = [];
    if (!port.surface || !world) return out;
    /* How much of its own air the place has to grow. A breathable world
     * needs almost none; a rock needs all of it. */
    /* A twilight world breathes in its ring but farms under glass anyway:
     * the light is a permanent dawn or a hard seasonal swing, and crops
     * want more than that. Somewhere between a garden world and a rock. */
    var need = !world.habitable ? 1
             : (world.habitableBand === 'terminator' || world.habitableBand === 'equator') ? 0.6
             : 0.25;
    var dev = 0.35;
    if (port.market && typeof port.market.dev === 'number') dev = port.market.dev;
    var count = Math.max(1, Math.round((1 + dev * 3) * need));
    for (var i = 0; i < count; i++) {
      out.push({
        u: rng.angle(),
        r: rng.range(1.15, 1.15 + 0.7 + dev * 0.5),
        rad: rng.range(0.06, 0.10 + dev * 0.09),     // pad radii
        h: rng.range(0.55, 0.85),                    // as a fraction of rad
        /* The glass is lit from inside at night and the crop shows through
         * it — that green is the whole point of the building. */
        crop: rng.pick(['#6fe08a', '#4fc86e', '#8fe07a', '#3fbf7f'])
      });
    }
    return out;
  }

  /* ---- THE CONTROL CABINET ----------------------------------------------
   * The apron doors, the lift, the inner gate and the bay gates are not
   * commanded on the port. They answer to a hardened cabinet standing on the
   * rock beside the works, and `ref/PORT-MODELS.md` calls it `interior.control`.
   *
   * TWO PROPERTIES DO ALL THE WORK, and they are why this is an object in the
   * world rather than a flag on the port:
   *
   *   It is OUTSIDE. A computer that lets you in cannot be inside the thing
   *   it lets you into, or nobody could get in the first time — and there
   *   would be nothing to break into either.
   *
   *   It is EXPOSED. You can set down beside it, and so can somebody who was
   *   never granted anything. That is the mechanic: faction standing decides
   *   the odds of being GRANTED, and has no bearing at all on whether the
   *   cabinet can be TAKEN.
   *
   * Synthesised here rather than read from the model, deliberately. Most
   * ports in any galaxy have no GLB at all and fall back to a procedural
   * mesh (see `src/ports.js is optional` in CLAUDE.md); a mechanic that only
   * existed at modelled ports would be a mechanic almost nobody meets. A
   * modelled `interior.control` overrides this when one arrives.
   *
   * DERIVED, so it is the same cabinet every time you come back to it. The
   * ATTEMPT is a die roll and is meant to be unrepeatable — that is the
   * customs-search exemption in doctrine 1 — but the lock's difficulty is
   * part of the world and must not shift under the player between visits. */

  /* Pad radii. The model quotes 220 units against a pad radius of about
   * 13.6, so a shade over sixteen. Kept in pad radii like every other port
   * dimension so it survives a change of model scale. */
  var CONTROL_RANGE = 16;

  function controlFor(port, sys) {
    if (!port) return null;
    if (port._control !== undefined) return port._control;
    /* An orbital clamp has no rock to stand a cabinet on and no doors of
     * this kind to open. Null rather than a stub: `refusals carry reasons`
     * applies to code paths too, and a caller can say why. */
    if (!port.surface) { port._control = null; return port._control; }

    var dev = (port.market && typeof port.market.dev === 'number')
              ? port.market.dev : 0.35;
    /* Salt first, then the two things that identify this cabinet in this
     * universe — the same shape `manifestFor` hashes a pirate's hold with. */
    var rng = new RNG('control|' + ((sys && sys.seed) || '') + '|' + port.id);

    /* A developed port has better locks. The jitter is what stops the whole
     * galaxy's security being a straight function of population — a backwater
     * with a paranoid administrator is more interesting than a curve.
     *
     * The range is deliberately wide but never certain at either end: 0.95
     * is a lock you will usually fail and 0.15 one you will usually beat,
     * and neither is 0 or 1, because a mechanic that is sometimes impossible
     * teaches the player to stop trying it. */
    var diff = 0.22 + dev * 0.55 + rng.range(-0.12, 0.12);
    diff = Math.max(0.15, Math.min(0.95, diff));

    port._control = {
      node: 'controlSystem',
      channel: 'comms',
      addressedTo: 'adjacent',
      commsRange: CONTROL_RANGE,
      /* Where it stands, in the port's own mouth-relative frame: beside the
       * apron, on the surface, clear of the door band. `sim.js` turns this
       * into a world point with `groundBasis`, the same way a berth is
       * placed, rather than a second derivation of the same geometry. */
      at: { x: rng.pick([-1, 1]) * rng.range(1.25, 1.8),
            y: rng.range(-0.35, 0.55), z: 0 },
      access: { granted: false, needs: 'dockingClearance' },
      security: {
        owner: port.faction || null,
        hackDifficulty: diff,
        alarmOnFail: true,
        /* A BREACH IS NOT A LAUNCH CLEARANCE. Both permissions are spent
         * where they are used and the model says so explicitly; breaking in
         * gets you through the door you are standing at, and the way out is
         * still a conversation you have to have. */
        launchClearance: 'separate'
      }
    };
    /* At a platform the cabinet stands on the hub's deck, not on the sea
     * where the shaft table would put it. Moved after the draws, so the
     * lock's difficulty is the same roll it always was. */
    if (isSeaPlatform(port)) {
      var rr = port.radius || 1;
      port._control.at = { x: port._control.at.x > 0 ? SEA_HUB_KM * 0.7 / rr : -SEA_HUB_KM * 0.7 / rr,
                           y: 0, z: SEA_DECK_KM / rr };
    }
    return port._control;
  }

  function buildPortDressing(sys, base) {
    var rng = base.fork('port-dressing');
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) dressPort(sys, ports[i], rng);
  }

  /* One port's dressing. buildPortDressing runs it over every port on one
   * stream, so the draws are what they always were; a station the player
   * founds (stations.js) runs it once on a stream of its own. */
  function dressPort(sys, port, rng) {
      var host = port.parentBody || null;
      port.dressing = {
        signs: portSigns(port, rng),
        blocks: port.surface ? portBlocks(port, host, rng) : [],
        domes: port.surface ? portDomes(port, host, rng) : [],
        /* Approach lighting. Surface pads run warm sodium, orbital docks
         * run cold — it is the quickest way to tell at a glance whether
         * you are looking at something on a planet or something in orbit. */
        padLight: port.surface ? '#ffb45c' : '#7fd0ff',
        hazard: rng.chance(0.5) ? '#ffcf3b' : '#ff7a3b',
        grime: rng.range(0, 1),
        /* WHERE THE CITY STANDS on a modelled city site (Astra,
         * 2026-10-24: "randomize the location of the city portion and the
         * domes ... without putting them on the landing apron or the
         * door"). Render.citySpot turns this into a place clear of the
         * pad, the runway and the doors. Its OWN stream, salted like the
         * control cabinet's, so drawing it moves nothing else in the
         * dressing or the galaxy. */
        citySeed: port.surface ? new RNG('city|' + ((sys && sys.seed) || '') + '|' + port.id).range(0, 1) : null
      };
  }

  function collectLandable(body, out) {
    if (body.kind !== 'planet' && body.kind !== 'moon') return;
    if (body.type === 'gasGiant' || body.type === 'iceGiant') return;
    if (surfaceGravity(body) > MAX_SURFACE_G) return;
    out.push(body);
  }

  var PAD_PRE = ['Kestrel', 'Low', 'Ashford', 'Barrow', 'Cinder', 'Downwell',
                 'Estuary', 'Farside', 'Groundside', 'Harrow', 'Lowgate', 'Terminus'];
  var PAD_SUF = ['Field', 'Downport', 'Landing', 'Strip', 'Pads', 'Starport',
                 'Groundport', 'Basin'];
  /* Named differently from the open pads on purpose: a pilot should be able
   * to tell from the comms list alone that this one is a hole in the
   * ground, before the shaft ever comes into view. */
  var UNDER_SUF = ['Vault', 'Deep', 'Hold', 'Undercroft', 'Bunker', 'Depths'];

  /* ---- HOW BIG A STATION IS DRAWN ------------------------------------
   *
   * A station's radius used to be rng.range(0.6, 3.2) km and nothing
   * checked it against anything. That number is where the station models'
   * whole sense of scale went to die: `Claude outputs/station.js` sized
   * every berth aperture off the fleet's real bounding boxes with 0.6 m of
   * clearance, the converter then normalised the model to radius 1, and
   * this multiplied it by a kilometre figure with no relation to a ship.
   * The result was a docking bay 590 m long for a hull you could park in a
   * garage — and inside one, nothing but a grey field, because the far wall
   * was half a kilometre away. Exactly the lesson the surface pads already
   * learned (see the pad-radius note below).
   *
   * So the range stays and gets a scale factor, which is the one number
   * that decides how a station reads against the fleet. ONE rng draw either
   * way, deliberately: changing the bounds would have shifted every
   * downstream draw in the substream and quietly rebuilt the galaxy
   * (doctrine 2).
   *
   * HOW LOW IT CAN GO IS MEASURED, NOT CHOSEN. test/berths.test.js prints
   * the tightest hull-in-a-bay pairing anywhere in the game every run; this
   * factor is set so that figure stays comfortably above 1, which is what
   * "every station works with every ship" means in a number. Shrink this
   * past what the test reports and the smallest hull stops fitting the
   * smallest bay at the smallest station. */
  /* 3.5, and the old reasoning was measuring the wrong thing.
   *
   * 0.35 came from the berth sweep, which compares a hull against the berth
   * ANCHOR BOX and reported a comfortable 1.7-2.7x. But a berth anchor is
   * not a room — it is a volume hung over the alcove, and on every station
   * in the library it extends down through the deck into the structure
   * below (see Render.berthDeck). Measured against the art instead, by
   * casting from the deck a hull actually rests on, the clear space above
   * it is 0.010-0.061 station radii. At 0.35 that is 2.1 m of headroom in
   * the worst berth of the smallest station, for a hull 8.6 m tall and 25 m
   * long: the ship was parked through the ceiling and the camera had
   * nowhere to stand but inside the plating. The grey bay.
   *
   * 2.1 is where it settled, and it took two passes to get there. 0.35 was
   * the measured floor — the tightest hull/bay pairing in the whole cross
   * product at 1.7x — and the stations read as models rather than places.
   * 3.5 was Astra's call between three costed options and fixed that from
   * the OUTSIDE, which is where she was looking when she chose it. From
   * the inside it overshot: the berth anchor at Waypoint Dock measured
   * 2.16 km x 1.20 km x 0.91 km around a 25 m ship, and her read of it was
   * "it's just a square box room with no decorations" — which it was, in
   * the sense that a cathedral is a box. Nothing was missing; the nearest
   * wall was three hundred metres away.
   *
   * 2.1 is six times the measured floor rather than ten, again her call.
   * Radii run 1.3-6.7 km and the same berth comes down to about 1.3 km,
   * which is still enormous and is meant to be — the rest of that gap is
   * closed by dressing the bay at the size of the SHIP rather than by
   * shrinking the station any further.
   *
   * WHAT THIS DRAGS WITH IT, because a tenfold change in the size of every
   * station is not a local edit: anything written as an absolute distance
   * near a station is now measured against something ten times bigger.
   * Grep for the ones that matter before trusting this — the clearance hail
   * radius and the arrival legs both are. Run test/berths.test.js, which
   * prints the fit, and physics.test.js, which flies the arrival. */
  var STATION_SCALE = 2.1;

  /* The smallest a docking envelope may get, in km. Generous by real-world
   * standards on purpose — this is a game, and fumbling the last fifty
   * metres of a manual approach because the envelope was modelled on the
   * ISS's is not the difficulty we want (the note on dockMaxSpeed has said
   * so since stations were first generated). It is a floor rather than a
   * fixed size so a genuinely big station still gets a big envelope. */
  var DOCK_CAPTURE_MIN = 1.2;

  /* Shaft depth and width, in pad radii. Fixed rather than randomised so
   * every underground bay shares one mesh (see Render.stationMeshes) —
   * the geometry is built once, in units of its own pad radius, and every
   * instance just scales it. */
  var UNDERGROUND_DEPTH = 4.0;
  var UNDERGROUND_TUNNEL = 1.35;

  /* EVERY surface port is now a hole with a door on it — there are no open
   * aprons left. A starport is a collar standing proud of the ground, a
   * shaft the pad rides down, and a hangar at the bottom; an "underground
   * bay" is simply the deep version of the same structure, and `underground`
   * survives as the flag that picks the depth and the naming rather than as
   * a different kind of place.
   *
   * The shallow depth is about a pad radius, so a typical field puts its
   * hangar six hundred metres down — far enough to feel like somewhere you
   * were taken, close enough that the descent is not a bus journey. */
  var SHALLOW_DEPTH = 0.9;

  /* How far the entrance collar stands above the ground, in pad radii.
   * Around twenty metres on a typical pad, which is what Astra asked for:
   * enough that the mouth reads as a structure rather than as a hole, and
   * enough to keep it clear of the planet's own surface in the depth
   * buffer (see PAD_GROUND_LIFT in main.js, which this replaces). */
  var COLLAR_HEIGHT = 0.02;

  /* ---- the shape of a bay, in ONE place --------------------------------
   *
   * Every number below is in PAD RADII and measured from the shaft MOUTH,
   * with +z up. Three modules need them and all three have to agree:
   *
   *   render.js  builds the mesh from these,
   *   sim.js     stands the docked ship on the floor and in a berth,
   *   main.js    keeps the exterior camera inside the room.
   *
   * They were three separate sets of magic numbers, and the result was a
   * hangar floor the ship did not stand on and a camera that spent its
   * time inside the concrete. A shared table is the fix: get one of them
   * wrong now and all three are wrong together, which is at least visible.
   *
   * BERTHS: alcoves off the chamber wall, big enough for a hull and no
   * bigger. One of them is the large bay; the rest take a small or a
   * medium without caring which, exactly as Astra asked. */
  /* Everything here is SQUARE. Astra's note: the ports read as too round.
   * A starport is poured concrete and welded plate — it is built out of
   * straight cuts and right angles, and the only round thing about one
   * should be the things that actually turn. So the mouth is a square
   * hatch, the shaft is a duct, and the hangar is a shed. */
  /* THE SHED IS A BUILDING, NOT A FIELD, and these numbers used to say
   * otherwise. At 1.30 pad radii the chamber was 260 to 620 m across for a
   * hull you could park on a tennis court — the far wall half a kilometre
   * off, which is the "featureless grey field" this very file warns about a
   * few lines up and then went and built anyway. The apron above it is
   * unchanged and deliberately so: a big concrete field with a normal-sized
   * hangar door in it is what an airport looks like, and the field is what
   * gives a port its sense of place.
   *
   * Sized against what has to fit, and the sizing is MEASURED: six berths,
   * three to a wall, two rows facing each other across a central lane, for
   * hulls up to 25 m on their longest axis. test/berths.test.js reports the
   * four numbers that decide it every run — whether the hatch passes the
   * widest hull, whether there is headroom over the tallest, whether
   * neighbouring berths overlap, and whether a parked hull stays inside the
   * chamber instead of sticking out through the wall. The last of those
   * caught this table's first draft at 0.64x, which is a ship parked
   * through the concrete. */
  var BAY_MOUTH_R = 0.20;        // half-width of the square mouth
  var BAY_THROAT_R = 0.16;       // and at the bottom of the duct
  /* 0.62 rather than the 0.50 this table first shipped with, and the extra
   * is not slack — it is the arithmetic. Three hulls 25 m wide need 75 m of
   * wall plus half a hull of clearance at each end, so 100 m of wall is the
   * MINIMUM a three-berth row can use, which is exactly 0.50 at the
   * smallest pad the generator makes. Sitting on the minimum means every
   * margin is 1.0x and the first hull to gain a metre is parked through the
   * end wall. 0.62 buys the row about a quarter more room than it needs. */
  var BAY_CHAMBER_X = 0.62;      // the shed, inside faces, half-extents
  var BAY_CHAMBER_Y = 0.42;
  var BAY_HEADROOM = 0.20;       // floor to ceiling
  var BAY_BERTH_Y = 0.26;        // berths line the two long walls
  var BAY_STANDOFF = 0.012;      // gear-to-floor once parked
  var BERTH_COUNT = 6;           // five interchangeable, plus the large one
  var BAY_LIFT = 0.04;           // the model stands this proud of the ground

  /* What a MODELLED bay says about itself, or null. Field by field, so a
   * model that declares a floor and a mouth but no chamber gets its own
   * floor and mouth and the shared table's chamber — rather than an
   * all-or-nothing swap that would punish a half-finished model.
   *
   * Reached through `global` at call time rather than bound at load:
   * render.js owns the port library and loads after this file. Ports are
   * keyed by ROLE, which is what the model files are named for.
   *
   * These numbers are load-bearing. The camera clamps against chamberX/Y
   * and floorZ/ceilZ, and berthOffset parks ships against berthY — so this
   * is the function that decides whether a modelled shed is somewhere a
   * ship can actually sit, and it is why the converter warns about a berth
   * outside its own chamber instead of quietly writing it out. */
  function modelledBay(port) {
    var R = global.Render;
    if (!R || !R.libPort || !R.portModelFor || !port) return null;
    /* THE SAME KEY THE RENDERER DRAWS WITH. Not a second guess at it: if
     * this picked 'surface' where portModelFor picks 'bay' — which an
     * earlier version of this function did — the game would draw one shed
     * and park ships to another one's dimensions. */
    var got = R.libPort(R.portModelFor(port));
    return got && got.geom ? got.geom : null;
  }

  /* The berths the MODEL declares, each as a box in the port's own
   * normalised frame, or null when the model declares none.
   *
   * Separate from modelledBay because it answers a different question and
   * degrades separately: a model can know how many bays it has and still
   * not declare a chamber, which is exactly where the four station patterns
   * are today. Same key as modelledBay, for the same reason — one decision
   * about which model a port wears, never two. */
  function modelledBerths(port) {
    var R = global.Render;
    if (!R || !R.libPort || !R.portModelFor || !port) return null;
    var got = R.libPort(R.portModelFor(port));
    var b = got && got.anchors && got.anchors.berths;
    return (b && b.length) ? b : null;
  }

  /* THE ORDER, and it is the only one. glTF node order is whatever the
   * authoring tool wrote, so berth `k` would mean a different alcove after
   * a re-export; sorting by position pins it. Every consumer that indexes a
   * model's berths goes through here — berthOffset, berthApertures, and
   * Sim.berthBoxes/berthRoom via their own call to the same comparator —
   * because two orderings is exactly the disagreement that measures a ship
   * against one bay and parks it in another. */
  function sortModelBerths(mb) {
    return mb.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
  }

  /* THE WAY IN THROUGH A HEAVY BAY (2026-09-24), or null.
   *
   * Astra: an S/M ship should be able to "path all the way through to the S
   * or M bay from the L bay entrances". glb2hulls finds that route in the
   * art where the art has one (interiorRoutes) and writes it on the S/M
   * berth: `entry`, the L berth it comes in by, in the same sorted order as
   * every other berth index, and `via`, the corners between the two stands
   * in the model's normalised frame. This only reads it back. */
  function berthRoute(port, i) {
    var mb = modelledBerths(port);
    if (!mb) return null;
    var sorted = sortModelBerths(mb);
    var k = ((i % sorted.length) + sorted.length) % sorted.length;
    var b = sorted[k];
    if (!b || typeof b.entry !== 'number' || !b.via || b.entry === k || !sorted[b.entry]) return null;
    /* `ride`: [i, j], the via corners where the hull boards a lift car and
     * where it gets off, when the route rides one (glb2hulls, 2026-10-16).
     * The arrival stops on the car and lets it run - see arrivalPose. */
    return { entry: b.entry, via: b.via, cls: b.cls || null, ride: b.ride || null };
  }

  /* THE WAY DOWN TO A GROUND SITE'S BERTH (2026-09-24), or null.
   *
   * Astra: the ground stations' "bays live underground". glb2hulls finds,
   * for every berth of a model that declares entrances (a surface pad door
   * with its 45-degree cargo lift, a hangar door, a portal in a mountain
   * face), the route in from one of them, and writes it on the berth as
   * `door` (the entrance's index in the model's `entrances`) and `doorVia`
   * (the corners, in the model's normalised frame). This reads it back,
   * with the entrance itself: where it is, and which way is outside. */
  function berthDoorRoute(port, i) {
    var mb = modelledBerths(port);
    if (!mb) return null;
    var sorted = sortModelBerths(mb);
    var k = ((i % sorted.length) + sorted.length) % sorted.length;
    var b = sorted[k];
    if (!b || typeof b.door !== 'number' || !b.doorVia) return null;
    var R = global.Render;
    /* The index entry, not libPort: entrances are metadata, and reading
     * them must not fetch a model's triangles. */
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var lib = id && global.PortLib ? global.PortLib[id] : null;
    var e = lib && lib.entrances && lib.entrances[b.door];
    if (!e || !e.mid) return null;
    return { door: b.door, node: e.node || null, mid: e.mid, normal: e.normal || [0, 0, 1],
             via: b.doorVia, lift: !!b.doorLift };
  }

  /* Any other anchor bucket the model declares, or null. */
  function modelledAnchors(port, bucket) {
    var R = global.Render;
    if (!R || !R.libPort || !R.portModelFor || !port) return null;
    var got = R.libPort(R.portModelFor(port));
    var b = got && got.anchors && got.anchors[bucket];
    return (b && b.length) ? b : null;
  }

  /* WHERE THIS BERTH'S DOORS ARE, measured rather than assumed.
   *
   * A modelled berth carries a `normal` — the one thing a bounding box
   * cannot tell you — and the model's `gates` and `innerGates` buckets sit
   * on that same axis: the outer doors a ship comes in through, and the
   * inner gate that opens onto the concourse behind. Across the four
   * patterns the outer doors stand 0.17–0.23 station radii outboard of the
   * throat floor and the inner gate about the same inboard, but those are
   * observations, not constants — a station is free to be built otherwise,
   * and the arrival should follow the art rather than a number typed here.
   *
   * MATCHED GEOMETRICALLY, NOT BY NAME. The node names do carry a shared
   * prefix (berthSM0ThroatFloor / berthSM0SlidingDoorL2 / berthSM0InnerGate)
   * and it is tempting, but a ring mirrors its patterns: two different
   * alcoves on opposite sides of the hub answer to `berthSM0`, and matching
   * on the string alone would send a ship in through the far side's doors.
   * So an aperture belongs to this berth when it lies closest to the LINE
   * the berth opens along, and on the correct side of it.
   *
   * Returns { normal, gate, inner } with `gate` a positive distance
   * outboard and `inner` a negative one inboard; either can be null when
   * the model declares no such aperture. Null overall when there is no
   * modelled berth, or it carries no normal to measure along. */
  function berthApertures(port, i) {
    var mb = modelledBerths(port);
    if (!mb) return null;
    var sorted = sortModelBerths(mb);
    var k = ((i % sorted.length) + sorted.length) % sorted.length;
    var b = sorted[k];
    if (!b || !b.normal || !b.mid) return null;
    var n = b.normal, m = b.mid;

    /* Closest to the berth's own axis wins; among equals, the nearest one
     * along it. Distance along the normal is signed, so `side` is what
     * separates the way in from the way further in. */
    function pick(list, side) {
      if (!list) return null;
      var best = null;
      for (var j = 0; j < list.length; j++) {
        var a = list[j];
        if (!a || !a.mid) continue;
        var dx = a.mid[0] - m[0], dy = a.mid[1] - m[1], dz = a.mid[2] - m[2];
        var d = dx * n[0] + dy * n[1] + dz * n[2];
        if (side > 0 ? !(d > 1e-4) : !(d < -1e-4)) continue;
        var px = dx - d * n[0], py = dy - d * n[1], pz = dz - d * n[2];
        var miss = Math.sqrt(px * px + py * py + pz * pz);
        if (!best || miss < best.miss - 1e-6 ||
            (Math.abs(miss - best.miss) <= 1e-6 && Math.abs(d) < Math.abs(best.d))) {
          best = { miss: miss, d: d };
        }
      }
      return best ? best.d : null;
    }

    var gate = pick(modelledAnchors(port, 'gates'), 1);
    var way = entryLine(port, k, m, n, gate);
    return {
      /* `mid` rides along because it is the only thing a DOOR and a BERTH
       * can be matched on: render.js splits the leaves out of the shell and
       * remembers which berth anchor each one sits at, and the caller knows
       * which berth index it was given. Neither can turn one into the other
       * without this. */
      mid: m.slice(),
      normal: n.slice(),
      gate: gate,
      inner: pick(modelledAnchors(port, 'innerGates'), -1),
      /* HOW YOU GET TO THE DOOR FROM OPEN SPACE — see entryLine. `entry`
       * is the unit direction, in the model frame, from the door plane out
       * to open space; `exit` is how far along it the hull ends. Straight
       * out along the normal for every berth that opens onto space, which
       * is every berth the library had before 2026-09-21. */
      entry: way ? way.dir : null,
      exit: way ? way.exit : null,
      reachable: !!way
    };
  }

  /* ---- A DOOR YOU CAN FLY TO -----------------------------------------------
   *
   * Every berth used to open straight onto space: out along its normal was
   * open sky. The 2026-09-21 art broke that twice over. The cylinder's bays
   * ring its BORE, facing the axis, so straight out of a door is straight
   * across the bore into the bay opposite. And the hydrogen refinery's small
   * and medium bays face INWARD, into the station — its own notes say "S
   * and M never dock from outside; they come up through the heavy bay and
   * down the lift".
   *
   * So the way in is measured, not assumed: from the door plane, is there a
   * straight line to open space that touches nothing? The normal first,
   * because that is right for every station that already worked and keeps
   * them exactly as they were; then the directions a bore or a slot could
   * open along — the model's axes, and halfway between each and the normal.
   * The clear one that leans furthest outward wins. A berth with no clear
   * line at all is not a berth you can be sent to from outside, and
   * `reachable` says so (Sim.assignBerth reads it).
   *
   * Measured against the art with THIS berth's doors open and every other
   * door shut, which is the state a ship arriving at it actually meets.
   * Cached per model and berth: the answer is a fact about the model, and a
   * ray through twenty thousand triangles is not something to ask every
   * frame. */
  var ENTRY_CACHE = {};
  var ENTRY_REACH = 2.4;             // model radii: from the door to well clear of any hull

  function entryLine(port, k, m, n, gate) {
    var R = global.Render;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    if (!role || !R.portSegmentHit) return { dir: n.slice(), exit: 1 };
    var key = role + '#' + k;
    if (ENTRY_CACHE[key] !== undefined) return ENTRY_CACHE[key];
    var g0 = (typeof gate === 'number') ? gate : 0;
    var from = [m[0] + n[0] * g0, m[1] + n[1] * g0, m[2] + n[2] * g0];
    var doors = { open: 1, berthMid: m };

    function unit(v) {
      var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null;
    }
    var cands = [n.slice()];
    var axes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    /* Leaning further and further from the normal toward each axis: half
     * way, then two, four and eight parts axis to one part normal. A bay
     * on the wall of a long bore needs the steep ones — its way out runs
     * almost along the bore, only just clear of the wall it sits in. */
    [1, 2, 4, 8].forEach(function (w) {
      axes.forEach(function (a) {
        var h = unit([a[0] * w + n[0], a[1] * w + n[1], a[2] * w + n[2]]);
        if (h) cands.push(h);
      });
    });
    axes.forEach(function (a) { cands.push(a); });

    var best = null;
    for (var c = 0; c < cands.length; c++) {
      var d = cands[c];
      var out = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      if (!(out > 1e-3)) continue;              // never in through the back of the bay
      /* Nudged a whisker off the door plane, so the leaves' own edges at
       * the plane do not count as being in the way of leaving it. */
      var a0 = [from[0] + d[0] * 0.01, from[1] + d[1] * 0.01, from[2] + d[2] * 0.01];
      var b0 = [from[0] + d[0] * ENTRY_REACH, from[1] + d[1] * ENTRY_REACH,
                from[2] + d[2] * ENTRY_REACH];
      if (R.portSegmentHit(role, a0, b0, doors)) continue;
      if (!best || out > best.out + 1e-9) best = { dir: d, out: out };
      if (c === 0) break;                       // the normal is clear: nothing to improve on
    }
    var res = null;
    if (best) {
      /* Where the hull ends along it: the farthest point any model vertex
       * projects to, which is where "out of the station" starts. */
      var lib = R.libPort ? R.libPort(role) : null;
      var far = 0, sv = lib && lib.shell && lib.shell.v;
      if (sv) {
        for (var q = 0; q < sv.length; q += 7) {
          var dd = (sv[q][0] - from[0]) * best.dir[0] + (sv[q][1] - from[1]) * best.dir[1] +
                   (sv[q][2] - from[2]) * best.dir[2];
          if (dd > far) far = dd;
        }
      }
      res = { dir: best.dir, exit: far };
    }
    ENTRY_CACHE[key] = res;
    return res;
  }

  /* Is this port a HALL IN ORBIT rather than a shaft in the ground? Asked in
   * one place, for the reason portModelFor is one place: sim.js, main.js and
   * render.js all ask bayGeometry where a bay is, and a station that
   * answered from the shaft table in one of them and the hall table in
   * another is the disagreement that parks a hull inside a wall. */
  function orbitalPort(port) {
    return !!(port && !port.surface &&
              (port.kind === 'station' || port.type === 'station'));
  }

  /* The shaft table, lifted out so the two default tables sit side by side
   * and neither can quietly become the other's fallback. */
  function shaftBay(port) {
    var r = port.radius || 1;
    var depth = (port.shaftDepth || 0) / r;
    return {
      depth: depth,
      mouthZ: 0,                     // a shaft's mouth IS the frame origin
      mouthR: BAY_MOUTH_R, throatR: BAY_THROAT_R,
      chamberX: BAY_CHAMBER_X, chamberY: BAY_CHAMBER_Y,
      floorZ: -depth, headroom: BAY_HEADROOM,
      berthY: BAY_BERTH_Y, standoff: BAY_STANDOFF,
      berths: BERTH_COUNT, lift: BAY_LIFT, station: false
    };
  }

  /* ---- THE SEA PLATFORM (2026-11-02) --------------------------------------
   *
   * Astra's design: a floating, oil rig style of port for ocean worlds,
   * with pads under protective domes that open and close to keep the waves
   * off ships and their cargo, and a central bar, connected by covered
   * tubes.
   *
   * So a sea platform is a hub and eight pads, each its own semi-submersible
   * (columns standing on pontoons under the swell, a deck above it), joined
   * to the hub by a covered tube. Berth k is pad k. Berth 0 is a large one,
   * as everywhere else, and so is berth 4 (see SEA_PADS).
   *
   * IT DOES NOT BOB. It is pontoon-stabilised, a semi-submersible built to
   * be still (Astra: "water has a floating, pontoon-stabilized port"): the
   * pontoons' buoyancy sits low, the columns are thin where the water line
   * crosses them so a crest changes the lift very little, and the deck
   * rides above the swell. And a pad that moved
   * would turn every berth, every arrival rail and every camera clamp into
   * a function of the sea state as well as of t. So the deck is bolted to
   * the world exactly as a ground port is - lat, lon, spin - and only the
   * water moves (gl.js, the sea section).
   *
   * IN KILOMETRES, NOT PAD RADII. A ground port scales with its rolled pad
   * radius because a shed should; a pad here has to hold a HULL, and a hull
   * is the same size at every port. The tables below are therefore absolute
   * and seaBay converts them into this port's pad radii, which is the unit
   * every consumer of bayGeometry already reads. The radius stays the port's
   * own (its identity, its capture envelope, its market) - only the
   * platform's dimensions ignore it.
   *
   * SIZED FOR THE TRAFFIC, which is the measured part: SHIP_CLASSES puts a
   * waste hauler (0.090 km, the largest hull that is NOT routed to the large
   * bay, Sim.LARGE_ROUTE_SIZE 0.10) on an ordinary pad and a tanker (0.150)
   * on the large one. A dome has to cover the hull it is protecting, so the
   * small dome is 100 m across and the large one 170 m. */
  var SEA_DECK_KM = 0.028;          // deck above the sea, clear of the swell
  var SEA_HUB_KM = 0.046;           // the hub's half-width
  var SEA_DOME_KM = [0.085, 0.050]; // dome radius: large pad, ordinary pad
  var SEA_DOME_RISE = 0.62;         // of the dome's radius: its height over the deck
  /* EIGHT PADS, TWO OF THEM LARGE, and both numbers are measured. These
   * ports are on busy worlds (highports, shipyards, the settled oceans),
   * and over 120 kawartha systems and three days a sea platform had a
   * median of five ships moored at once and eight or fewer 92% of the time
   * (ten or fewer 97%); two or more large hulls at once 2.5% of the time.
   * Six pads with one large, the shed's count, would have had ships
   * sharing a pad a third of the time. Over eight, the extras hold off the
   * rig (Sim.dockPose) rather than stand two to a dome.
   *
   * THE TUBES ARE THREE LENGTHS, AND THE SHORT ONES ARE FOR YOU (2026-12-29).
   * Astra: "The walking distance between the landing pad and the hub at the
   * sea stations is too long - bigger ships should have to dock further
   * out, or however it takes to get the player as close to the hub as
   * possible in terms of berth number, as allowed by hull size."
   *
   * Every tube used to be 120 m, because eight domes on ONE ring need a
   * ring that long for their petals to open beside each other - so the
   * walk from an ordinary pad was 170 m of nothing, and no choice of berth
   * could shorten it: every ordinary pad was the same distance out. The
   * pads do not have to share a ring. Staggered, neighbours stand at
   * different distances and their petals open past each other:
   *
   *   - the four DIAGONAL pads (1, 3, 5, 7) stand close in, 40 m of tube;
   *   - the two ordinary pads east and west (2, 6) at 90 m;
   *   - the two LARGE pads north and south (0, 4) furthest out, at 115 m,
   *     which is where a dome 170 m across has to be for its leaves to
   *     clear the pads either side of it.
   *
   * MEASURED, NOT CHOSEN (doctrine 6). What bounds each number is an open
   * petal: a leaf swung out past vertical reaches some 30 m beyond its
   * drum. 40 m is the shortest tube at which a diagonal pad's leaves clear
   * the hub's block and derrick with metres to spare (at 30 m they touch);
   * 90 and 115 are the shortest, in 5 m steps, that keep an open leaf 10 m
   * off the neighbouring shut dome. seaplatform.test holds all of it: the
   * leaf-to-dome gap, the leaf-to-hub gap, and the walk itself.
   *
   * Sim.assignBerth gives you a close pad whenever your hull is allowed
   * one, and the timetable's ships take the others first (Sim.padOrder). */
  var SEA_TUBE_KM = [0.115, 0.040, 0.090];   // hub wall to drum: large pad, close pad, the ordinary pads east and west
  var SEA_PADS = 8;
  function seaLarge(k) { return k === 0 || k === SEA_PADS / 2; }
  /* The pads on the short tubes: the odd ones, on the diagonals. */
  function seaNear(k) { return (((k % SEA_PADS) + SEA_PADS) % SEA_PADS) % 2 === 1; }
  function seaTube(k) { return seaLarge(k) ? SEA_TUBE_KM[0] : seaNear(k) ? SEA_TUBE_KM[1] : SEA_TUBE_KM[2]; }

  function isSeaPlatform(port) { return !!(port && port.seaPlatform); }

  /* Pad k, in KILOMETRES in the port frame (east, north, up off the sea at
   * the port's lat/lon). Berth 0 due north, the rest every forty-five
   * degrees round from it; 0 and 4, north and south, are the large pads. */
  function seaPad(k) {
    var n = SEA_PADS, kk = ((k % n) + n) % n;
    var dome = seaLarge(kk) ? SEA_DOME_KM[0] : SEA_DOME_KM[1];
    var ring = SEA_HUB_KM + seaTube(kk) + dome;
    var a = Math.PI / 2 + kk * 2 * Math.PI / n;
    return {
      k: kk, a: a, x: Math.cos(a) * ring, y: Math.sin(a) * ring,
      ring: ring, dome: dome, rise: dome * SEA_DOME_RISE, large: seaLarge(kk),
      tube: seaTube(kk), near: seaNear(kk), deck: SEA_DECK_KM
    };
  }
  /* The whole rig, for the mesh, the walk and the tests: one table. */
  function seaLayout() {
    var pads = [];
    for (var k = 0; k < SEA_PADS; k++) pads.push(seaPad(k));
    var reach = 0;
    pads.forEach(function (p) { reach = Math.max(reach, p.ring + p.dome); });
    /* `tube` is the SHORTEST one - the least any dome stands off the hub.
     * A pad's own is pads[k].tube. */
    return { deck: SEA_DECK_KM, hub: SEA_HUB_KM, tube: Math.min.apply(null, SEA_TUBE_KM), pads: pads, reach: reach };
  }
  /* The bay table at a platform, in THIS port's pad radii. A platform has
   * no shaft (depth 0); its "mouth" is the open top of a dome, and the
   * floor is the deck. The chamber is the whole rig: it is what the
   * shaft-shaped consumers (insideShaft's cheap box, the camera's fallback
   * room) fall back to, and Sim.berthRoom answers with the dome itself for
   * anything that knows which pad it is on. */
  function seaBay(port) {
    var r = port.radius || 1, L = seaLayout();
    var big = seaPad(0), small = seaPad(1);
    return {
      depth: 0,
      mouthZ: (L.deck + small.rise) / r,
      mouthR: small.dome / r, throatR: small.dome / r,
      chamberX: L.reach / r, chamberY: L.reach / r,
      floorZ: L.deck / r, headroom: big.rise / r,
      berthY: 0, standoff: BAY_STANDOFF,
      berths: SEA_PADS, lift: 0, station: false, sea: true
    };
  }

  /* HOW FAR OFF THE DECK A PARKED HULL SITS, and the reason it cannot stay
   * a fraction.
   *
   * `standoff` is 0.012 of a port radius, which is 1.2 m at the smallest
   * pad and 2.9 m at the largest — a gear-to-floor clearance, exactly as
   * its name says, for a bay measured in hundreds of metres. Stations are
   * measured in kilometres, and the same fraction put the hull 80 m above
   * its own deck at Waypoint Dock: a ship visibly hanging in mid-air in
   * the middle of a hangar, which is the complaint that produced berthState
   * in the first place, returning by the back door.
   *
   * A CONSTANT SCALED BY ANOTHER CONSTANT IS A BUG WEARING A DISGUISE —
   * next.md has that written down as a trap this project keeps hitting,
   * and this is another instance of it. So the clearance becomes what it
   * always meant: an absolute distance, measured off the fleet rather than
   * chosen. berthOffset places the hull's ORIGIN, which sits at the middle
   * of the model, so the hull needs half its own height plus somewhere to
   * put the gear. Taken from the TALLEST ship in the fleet, because a berth
   * has to work for any of them — the same rule every other number in the
   * bay tables follows.
   *
   * Still capped by the fraction, so a pad small enough that this would be
   * a large share of its own bay keeps the old answer and nothing about the
   * ground ports moves. */
  var GEAR_CLEAR_KM = 0.001;              // a metre under the gear
  var FLEET_HALF_H = null;
  function fleetHalfHeight() {
    if (FLEET_HALF_H !== null) return FLEET_HALF_H;
    var R = global.Render;
    FLEET_HALF_H = 0.005;                 // 5 m, if there is no hull library to ask
    if (R && R.hullSpan && R.HULL_ASSIGN) {
      var tallest = 0;
      Object.keys(R.HULL_ASSIGN).forEach(function (k) {
        var sp = R.hullSpan(k);
        if (sp && sp.h > tallest) tallest = sp.h;
      });
      if (tallest > 0) FLEET_HALF_H = tallest * 0.5;
    }
    return FLEET_HALF_H;
  }
  function cappedStandoff(port, frac) {
    var r = port.radius || 1;
    return Math.min(frac, (fleetHalfHeight() + GEAR_CLEAR_KM) / r);
  }

  function bayGeometry(port) {
    var m = modelledBay(port) || {};
    var num = function (a, b) { return typeof a === 'number' ? a : b; };
    /* WHICH DEFAULT TABLE — decided here, never by the caller. A MODELLED
     * bay still wins field by field on top of whichever table applies, so
     * this changes what an UNMODELLED station falls back to and nothing
     * else. Before it, every orbital station fell back to the surface
     * shed's numbers, which put its berths the better part of a station
     * radius outside its own hull — the "ship parked in open space a few
     * hundred metres off a station it is supposedly inside" that the
     * comment on berthState already complains about. */
    var d = orbitalPort(port) ? stationBay(port)
          : isSeaPlatform(port) ? seaBay(port) : shaftBay(port);
    var floorZ = num(m.floorZ, d.floorZ);
    return {
      depth: d.depth,
      /* Where along z the way IN is. Zero for a shaft, whose frame is
       * anchored at its own mouth; the hub face for a station, whose frame
       * is anchored at the middle of the thing. */
      mouthZ: d.mouthZ,
      station: d.station,
      mouthR: num(m.mouthR, d.mouthR),
      throatR: num(m.throatR, d.throatR),
      chamberX: num(m.chamberX, d.chamberX),
      chamberY: num(m.chamberY, d.chamberY),
      floorZ: floorZ,                       // top face of the hangar floor
      /* HEADROOM IS A HEIGHT, NOT A CEILING. A model gives an absolute
       * ceilZ; the constant gives a height above the floor. Reading the
       * model's ceiling as if it were a height would put the roof under the
       * floor of any deep bay, so the two are combined here rather than
       * being allowed to look interchangeable. */
      ceilZ: num(m.ceilZ, floorZ + d.headroom),
      berthY: num(m.berthY, d.berthY),
      standoff: cappedStandoff(port, num(m.standoff, d.standoff)),
      berths: num(m.berths, d.berths),
      /* How far the whole model stands proud of the ground. It exists so
       * the apron does not z-fight the planet's own surface, and the sim
       * has to add it too or the ship parks a few tens of metres under
       * the floor it is supposed to be standing on. */
      lift: num(m.lift, d.lift),
      /* A sea platform's table (seaBay): pads under domes, not a shed. */
      sea: !!d.sea
    };
  }

  /* ---- orbital-station interior -----------------------------------------
   * A surface bay is a shaft cut DOWN into the ground; a station bay is a
   * HALL cut IN along the ring's hub axis. Same idea — a mouth, a throat,
   * a chamber, berths on the floor — but the axis is the station's spin
   * axis, not local vertical, and the proportions are a hall (wide and not
   * very deep) rather than a well (narrow and deep). Crucially this returns
   * the SAME SHAPE of object bayGeometry does, so every downstream consumer
   * — the mesh, the camera clamp, berthOffset — reads it with no second
   * code path. The z axis here is "into the station along the hub"; the
   * mesh and camera will orient it with stationFrame, which already exists
   * and already spins with t.
   *
   * Still square, per Astra's note: a station is welded plate too, and only
   * the ring itself is a thing that turns. */
  /* WHAT z MEANS HERE, because L1 left it ambiguous and the mesh could not
   * be built until it was settled.
   *
   * z is the HUB AXIS, and +z is OUT OF THE HATCH — exactly as z is local
   * vertical and +z is out of the ground for a shaft. That is the whole
   * reason one shape of object can serve both: `floorZ`/`ceilZ` are still
   * the deck and the roof, `depth` is still mouth-to-deck, and the camera
   * clamp and the berth arithmetic still read them without branching.
   *
   * So the hall is entered along −z through a hatch on the hub face, runs
   * `depth` inward, and its DECK IS THE FAR END WALL. In a hub there is no
   * gravity to argue with: "down" is simply further in, which is also the
   * direction a ship is carried, and a hull standing on the deck has its
   * nose pointing back the way it came — which is the way it leaves.
   *
   * A true long hall, with the deck along one side and berths down its
   * length, cannot be described by this key set at all: floorZ/ceilZ and
   * `depth` would need two different axes. That is a bigger change than a
   * table and it is not this one.
   *
   * SCALE, and it has now been wrong in both directions. These are station
   * radii, and a station radius is 0.21–1.12 km. L1 guessed a hall wider
   * than the station containing it — a six-kilometre room for a forty-metre
   * ship. The correction over-shot: an eighth of that put a hull 0.017
   * radii from the wall in a room 0.17 across, twelve metres of clearance
   * at the smallest station, which is half a hull, with nothing left for
   * the camera to stand in. So these are no longer guessed at all. The
   * fleet's worst hull is 25 m on its longest axis and the smallest station
   * is 211 m of radius, and berths.test.js measures the five clearances
   * that decide whether a ship gets in and fits once it is there — hatch,
   * headroom, berth pitch, berth depth, end walls — against exactly those
   * numbers, at the radii the generator actually produces. The table below
   * is what makes the tightest of them pass with room to spare.
   *
   * The hall still fits INSIDE the procedural hub — radius 0.36, half-length
   * 0.50, and the chamber's far corner is at 0.328 — which remains the
   * cheapest possible proof that it is not too big. Change one and check
   * the other; render.js builds that hub. */
  var SBAY_MOUTH_Z  = 0.40;      // the hatch, on the hub face
  var SBAY_MOUTH_R  = 0.090;     // half-width of the square hatch
  var SBAY_THROAT_R = 0.085;     // it barely necks down — a doorway, not a duct
  var SBAY_DEPTH = 0.30;         // hatch to deck: the distance flown inside
  var SBAY_HEADROOM = 0.14;      // deck to roof
  var SBAY_CHAMBER_X = 0.26;     // the hall, inside faces, half-extents
  var SBAY_CHAMBER_Y = 0.20;
  var SBAY_BERTH_Y = 0.12;       // berths line the long walls
  var SBAY_STANDOFF = 0.012;
  var SBAY_BERTHS = 6;

  /* The station's own interior. Keyed off the station's radius the same way
   * bayGeometry keys off a pad's, so a big ring gets a big hall. Modelled
   * stations could later declare their own geom the way modelledBay does;
   * for now every procedural station shares this one table, which is the
   * same discipline the surface bay started from. */
  function stationBay(station) {
    /* The deck, `depth` in from the hatch. Everything is symmetric about the
     * hub axis in x and y, so the hall is still centred on the axis line —
     * it is only along z that it sits where it does. */
    var floorZ = SBAY_MOUTH_Z - SBAY_DEPTH;
    return {
      depth: SBAY_DEPTH,
      mouthZ: SBAY_MOUTH_Z,
      mouthR: SBAY_MOUTH_R,
      throatR: SBAY_THROAT_R,
      chamberX: SBAY_CHAMBER_X,
      chamberY: SBAY_CHAMBER_Y,
      floorZ: floorZ,
      /* Both, and deliberately: bayGeometry composes a ceiling out of
       * `headroom` field by field, and a caller reaching for stationBay
       * directly — the mesh builder does — wants the finished object. */
      headroom: SBAY_HEADROOM,
      ceilZ: floorZ + SBAY_HEADROOM,
      berthY: SBAY_BERTH_Y,
      standoff: SBAY_STANDOFF,
      berths: SBAY_BERTHS,
      lift: 0,                           // a station is not standing on anything
      station: true                      // consumers can tell a hall from a shaft
    };
  }

  /* Where berth `i` sits, in the same pad-radii mouth-relative frame.
   * Berth 0 is the large one and is given the extra elbow room; the rest
   * are evenly spaced round what is left. Deterministic, so a ship parked
   * in berth 3 is in berth 3 again after a save and a reload. */
  /* Where the three berths on a wall sit, AS A FRACTION OF THE CHAMBER'S
   * OWN HALF-LENGTH rather than as a distance.
   *
   * It used to be a constant in pad radii, ±0.95, written against a shed
   * whose chamber was 1.30 — so the berths sat at 73% of the way out and
   * everything was fine until the chamber moved. Then it was that constant
   * scaled by chamberX/BAY_CHAMBER_X, which is the same bug wearing a
   * disguise: it reads the ratio between one chamber and ANOTHER constant,
   * so the day BAY_CHAMBER_X itself changed, station berths jumped to
   * 0.2185 inside a 0.115 hall and surface berths to 0.95 inside a 0.50
   * shed — ships parked outside the room they are supposedly in, and a
   * camera clamp that collapsed onto the hull because the box it was given
   * did not contain the ship.
   *
   * A fraction cannot drift. (0.73 of the old 1.30 was 0.949, which is
   * where the original constant put them; 0.70 is that same shape, trimmed
   * so the end berths clear the end wall by half a hull with room over —
   * berths.test.js reports both margins every run.) */
  var BERTH_FX = [-0.70, 0, 0.70];

  /* `middle`: of a heavy bay other berths are reached through, the middle,
   * and not to one side of it where its own berth is (Sim.layBy). */
  function berthOffset(port, i, middle) {
    var g = bayGeometry(port);
    var n = Math.max(1, g.berths);
    var k = ((i % n) + n) % n;

    /* THE MODEL'S OWN BERTH, when it has one. Sorted so berth `k` is the
     * same alcove every time: glTF node order is whatever the authoring
     * tool wrote, and letting it decide would move a ship to a different
     * bay whenever a station was re-exported. Same argument that sorts the
     * muzzles.
     *
     * The anchor box is in the port's normalised frame, which is what this
     * function returns in, so its centre maps straight across — and it is
     * measured from the throat panels a hull would actually hit rather than
     * from a table that assumes every station is the same shed. The largest
     * bay is the large one, which is how the four patterns are built: one
     * heavy berth among the S/M ones.
     *
     * `standoff` is still added rather than parking the hull at the centre
     * of the volume, so a ship rests near the deck instead of floating in
     * the middle of its own bay. */
    var mb = modelledBerths(port);
    if (mb && mb.length) {
      var sorted = sortModelBerths(mb);
      var kk = ((i % sorted.length) + sorted.length) % sorted.length;
      var bx = sorted[kk];
      /* An anchor is {min,max,mid} as the converter writes it — but `mid`
       * is the only field every hand-made and older library is guaranteed
       * to carry, and reading `min[2]` off one that has none is a TypeError
       * thrown from inside the docking code. A berth with no extent is a
       * point, which is a perfectly good answer to "where is this bay". */
      var vol = function (b) {
        if (!b.min || !b.max) return 0;
        return (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
      };
      /* THE DECK, MEASURED — not the bottom of the box.
       *
       * This read `bx.min[2]` and called it the floor, which is the reading
       * a bounding box invites and it was wrong on every berth in the
       * library. The artist hung these boxes with their TOP at the deck and
       * let them extend down through it, so `min[2]` is sixty-four to
       * ninety-six metres inside the plating. Every ship in the game has
       * been parked under the floor it is supposed to be standing on, the
       * camera has been orbiting a point inside solid structure, and the
       * screen has filled with the unlit back of a wall — the grey bay.
       *
       * Render.berthDeck casts down the berth's own centreline and returns
       * the plate a hull will rest on. It falls back to the box when it
       * cannot measure, and this falls back to the old reading when there
       * is no renderer at all, so a headless caller still gets an answer. */
      var R2 = global.Render;
      var deck = (R2 && R2.berthDeck) ? R2.berthDeck(R2.portModelFor(port), i) : null;
      var floorZ = (deck === null || deck === undefined)
        ? (bx.min ? bx.min[2] : bx.mid[2])
        : deck;
      var biggest = 0;
      for (var vi = 1; vi < sorted.length; vi++) {
        if (vol(sorted[vi]) > vol(sorted[biggest])) biggest = vi;
      }
      /* AND ON THE STAND, NOT IN IT. The deck is the cast structure; the
       * stand Render.berthDressing builds sits a lift above that, and the
       * hull was parked off the cast deck as if the stand were not there —
       * Astra, at Waypoint Dock: "make the ship sit just a bit higher on
       * the launch pad, so it isn't embedded in it". Measured: the stand's
       * plate came out ~5.7 m above the deck and the tallest hull's keel
       * 1 m above it. So the stand's own height is added here, from the
       * one function that builds it. Only where there is a stand to stand
       * on — a modelled ORBITAL berth with a renderer (the stand is drawn
       * by drawStationModel, which ground ports do not go through); headless
       * callers keep the old number. */
      var stand = (R2 && R2.standTopKm && !port.surface && deck !== null && deck !== undefined)
        ? R2.standTopKm() / (port.radius || 1) : 0;
      /* A door high in a wall stands her inside, on the hall's floor
       * (Render.berthStandIn, 2026-11-04): the navy yards' heavy bays. */
      var sIn = (R2 && R2.berthStandIn && !port.surface) ? R2.berthStandIn(R2.portModelFor(port), i) : null;
      /* TO ONE SIDE OF THE WAY THROUGH (2026-12-24, Sim.layBy), where the
       * bay is also other berths' way in. `lane` is the middle of the bay,
       * which the way through still goes by; null where the two are one. */
      var lane = { x: bx.mid[0] + (sIn ? sIn[0] : 0), y: bx.mid[1] + (sIn ? sIn[1] : 0), z: floorZ + g.standoff + stand };
      var S2 = global.Sim, aside = (S2 && S2.layBy && !port.surface && !middle) ? S2.layBy(port, kk) : null;
      return {
        x: lane.x + (aside ? aside.x : 0),
        y: lane.y + (aside ? aside.y : 0),
        /* Floor of the bay, not its middle. */
        z: lane.z + (aside ? aside.z : 0),
        lane: aside ? lane : null,
        /* WHICH WAY THE BAY OPENS, from the throat's own orientation.
         *
         * The converter reduces each berth's node transform to a unit
         * vector and writes it as `normal`, which is the one thing a
         * bounding box cannot tell you and the simulation cannot
         * reconstruct. Measured across the four patterns it is exactly the
         * answer you would draw by hand: a cylinder's single bay opens
         * along -y, a ring's left-hand bays along -x and its right-hand
         * ones along +x, a spine's two rows likewise with the nose bay on
         * -y.
         *
         * This replaced a guess — "a berth on the +y side opens toward -y"
         * — which was wrong for more than half of them. The ring and the
         * spine carry their side bays at y roughly zero, so the sign test
         * pointed every one of them the same way, and a hull would have
         * been parked facing into the wall of its own alcove on one side of
         * the station.
         *
         * `facing` stays alongside it as the scalar the constant-table path
         * has always returned, so a caller that has not learned about
         * normals yet still gets an answer rather than undefined. */
        normal: bx.normal ? bx.normal.slice() : null,
        facing: bx.normal ? (bx.normal[1] < 0 ? 1 : -1) : 1,
        large: kk === biggest,
        /* The art's own size for this bay, 'L' or 'SM': what its door is
         * stencilled with (doorstencil.js). Not `large`, which is the one
         * biggest bay and leaves a yard's second heavy berth out. */
        cls: bx.cls || null,
        modelled: true,
        /* On a tilted bay's level pad (Render.berthPad, 2026-11-04) she
         * stands level: Sim.berthFacing takes the level part of the normal,
         * which there points 10-60 degrees up or down and pitched her nose
         * into the slope with it. */
        level: !!(R2 && R2.berthPad && !port.surface && R2.berthPad(R2.portModelFor(port), i)),
        /* A BAY THAT OPENS UP OR DOWN (2026-12-16): Sim.berthFacing lays
         * her level in it, belly on the floor, instead of nose out along
         * the normal - which stood her on her tail on the ring's launch bay
         * floor and on her nose in the Syndicate yard's floor throats.
         * Measured over every orbital model's bays: the normals' up part is
         * under 0.05 (390 bays), 0.17 (6), 0.37 (5, all on level pads),
         * 0.87 (15, all on level pads), or 0.98-1.0 (16: the ring's heavy
         * bays and the yard's throats, one of those on a level pad). 0.7,
         * forty-five degrees, sits in the empty middle. A bay on a level
         * pad is level already and keeps its own reading (`level` above),
         * which leaves the 15. Orbital only: a ground port's bays are its
         * own business (the ground departure was settled separately). */
        vertical: !port.surface && !!(bx.normal && Math.abs(bx.normal[2]) > 0.7) &&
                  !(R2 && R2.berthPad && R2.berthPad(R2.portModelFor(port), i))
      };
    }

    return tableBerthOffset(port, i);
  }

  /* THE CONSTANT TABLE'S OWN ANSWER, with no model consulted.
   *
   * Split out of berthOffset because two callers need the table rather than
   * whatever model the port happens to wear. render.js builds the
   * procedural hall mesh from it — that mesh is only ever drawn for a
   * station whose model declares no interior, and those are exactly the
   * stations that declare no berths either, so the table is what a ship
   * there is actually parked against. It used to ask berthOffset with a
   * stub port, which quietly picked up the berth anchors of an unrelated
   * model and drew this room's alcoves at x=-0.65 in a room 0.26 wide —
   * outside its own walls, on the wrong side of the deck.
   *
   * berths.test.js is the other caller, and for the same reason: it is
   * measuring the room, not the alcoves an artist placed in some other one. */
  function tableBerthOffset(port, i) {
    var g = bayGeometry(port);
    /* A platform's berth is its pad: on the deck, nose toward the hub down
     * its own tube - the way the walkway runs and the way a crew would
     * want the cargo doors. */
    if (isSeaPlatform(port)) {
      var sp = seaPad(i), rr = port.radius || 1;
      return { x: sp.x / rr, y: sp.y / rr, z: g.floorZ + g.standoff,
               normal: [-Math.cos(sp.a), -Math.sin(sp.a), 0],
               facing: Math.sin(sp.a) > 0 ? -1 : 1, large: sp.large, pad: sp };
    }
    var n = Math.max(1, g.berths);
    var k = ((i % n) + n) % n;
    var side = k < BERTH_FX.length ? 1 : -1;       // which long wall
    /* Spread ACROSS THE CHAMBER. See BERTH_FX: a fraction of the room the
     * berth is in is the only form of this that survives the room being
     * resized, and the room has been resized twice. */
    var x = BERTH_FX[k % BERTH_FX.length] * g.chamberX;
    /* MORE THAN SIX (2026-10-31): a station you founded takes one more
     * berth for every Berth clamp she carries. Three to a wall left berth
     * 7 parked on top of berth 4, so past six the walls share them out
     * evenly instead: half each, the + wall taking the odd one, spread
     * across the same eight-tenths of the room. Six or fewer is exactly
     * the table it always was. */
    if (n > BERTH_FX.length * 2) {
      var perWall = Math.ceil(n / 2);
      side = k < perWall ? 1 : -1;
      var j = side > 0 ? k : k - perWall, m = side > 0 ? perWall : n - perWall;
      x = (m > 1 ? -0.8 + 1.6 * j / (m - 1) : 0) * g.chamberX;
    }
    return {
      x: x,
      y: side * g.berthY,
      z: g.floorZ + g.standoff,
      /* Nose pointed at the middle of the shed, so a berthed ship faces
       * the open floor rather than the wall it is parked against. */
      facing: -side,
      large: k === 0
    };
  }

  /* A pad on a world's surface. It has no orbit — it is bolted to the
   * ground and goes round with the planet, so its position comes from a
   * latitude, a longitude and the world's rotation (see Sim.surfaceOffset).
   * Still a pure function of t, still exact a thousand years out.
   *
   * `ug` is the independent underground-bay stream (see the call site) —
   * kept off `rng` so this feature could be added without shifting a single
   * existing pad's name, position or size for a seed already in play. */
  function makeSurfacePort(world, rng, index, ug, twilight) {
    var g = surfaceGravity(world);
    /* Ports cluster at temperate latitudes on worlds anyone lives on and
     * anywhere at all on the ones nobody does.
     *
     * habitableGlobal on the main pass, not habitable: gauss and range do
     * not take the same draws, so a twilight world reading `habitable`
     * here would shift every pad rolled after it. The twilight pass
     * (`twilight` true) has its own streams and can read the new flag. */
    var settled = twilight ? world.habitable : world.habitableGlobal;
    var lat = settled
      ? rng.gauss(0, 0.55) : rng.range(-1.35, 1.35);
    lat = Math.max(-1.45, Math.min(1.45, lat));
    /* Pad radius in KILOMETRES, and it used to be 0.6–2.2 of them — a
     * two-kilometre apron and, once every port became a shaft, a hangar
     * nearly two kilometres across for a ship forty metres long. Seen from
     * orbit that reads fine; standing in it, every surface is a featureless
     * grey field because the nearest wall is half a kilometre away.
     *
     * 0.10–0.24 km is a starport at the scale of the things that use it: a
     * three-hundred-metre apron, a shed you can see the far end of, and a
     * town of five- to thirty-metre buildings rather than skyscrapers. All
     * the port's other measurements are multiples of this one, so they all
     * come down with it, and the seed stream is untouched — this is the
     * same roll, scaled. */
    var padRadius = rng.range(0.10, 0.24);
    /* Airless, sunbaked or radiation-scoured worlds bury their ports
     * against the weather; the pleasant ones mostly build in the open.
     * Rolled from `ug` — see the note above the function. */
    var underground = ug ? ug.chance(settled ? 0.18 : 0.42) : false;
    var shaftDepth = padRadius * (underground ? UNDERGROUND_DEPTH : SHALLOW_DEPTH);
    return {
      id: null,
      name: rng.pick(PAD_PRE) + ' ' + rng.pick(underground ? UNDER_SUF : PAD_SUF),
      kind: 'station', type: 'station',
      typeName: underground ? 'Underground Bay' : 'Starport',
      surface: true,
      underground: underground,
      shaftDepth: shaftDepth,
      tunnelRadius: padRadius * UNDERGROUND_TUNNEL,
      collarHeight: padRadius * COLLAR_HEIGHT,
      /* The berth is at the BOTTOM of the shaft, which is why elevation is
       * negative for every port now. The mouth is recovered with
       * Sim.portEntrance() — the model hangs from there, and so does the
       * approach; only the ship's final resting place is down here. */
      lat: lat, lon: rng.angle(), elevation: -shaftDepth,
      mass: rng.range(2e9, 4e10),
      radius: padRadius,
      color: underground ? '#a9d6ff' : '#ffd9a8',
      docking: true,
      /* Both are shafts now, so both want care — but a deep bay wants more
       * of it. The envelope is where the port takes an interest, not the
       * width of the mouth: a shallow field will pick you up from further
       * out and tolerate a brisker arrival, a four-radius drop will not. */
      /* Floored in kilometres as well as scaled by the pad, because the
       * pads shrank by a factor of ten and the envelope is about how
       * precisely a human can fly the last leg, not about how wide the
       * concrete is. Six pad radii of a 150 m pad is under a kilometre,
       * which turns a good approach into a miss. */
      dockCaptureRadius: underground ? Math.max(padRadius * 2.4, 1.2)
                                     : Math.max(padRadius * 6, 2.5),
      dockMaxSpeed: underground ? 0.018 : 0.030,          // 18 or 30 m/s
      surfaceGravity: g,
      orbit: null,
      children: []
    };
  }

  /* --- rotation ---------------------------------------------------------
   * Worlds did not spin until surface ports needed somewhere to be. Kept in
   * its own substream so adding it did not shift a single existing planet,
   * moon or station — the same discipline the extra ports were added under.
   *
   * Moons are tidally locked, because almost every real one is, which also
   * means a pad on a moon keeps the same face toward its planet: a nice
   * thing to be able to see from orbit. */
  function buildRotations(sys, base) {
    var rr = base.fork('rotation');
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'planet' && b.kind !== 'moon') continue;
      var r = rr.fork('spin-' + b.id);
      var period;
      if (b.kind === 'moon') period = b.orbit.period;
      else if (b.type === 'gasGiant' || b.type === 'iceGiant') period = r.range(8, 18) * 3600;
      else period = r.range(9, 90) * 3600;
      // Venus exists, so retrograde rotation should too, rarely.
      if (b.kind !== 'moon' && r.chance(0.06)) period = -period;
      b.rotation = {
        period: period,
        tilt: Math.abs(r.gauss(0, 14)) * DEG,
        phase: r.angle()
      };
      /* Twilight worlds override the draws above rather than skipping
       * them, so the per-body stream reads the same either way. */
      if (b.kind === 'planet' && b.tidallyLocked) {
        /* One day per year, the pole on the orbit's own normal, and phased
         * so longitude 0 is the point under the star.
         *
         * Tilt = inclination and az = the ascending node put the equator IN
         * the orbital plane, with the body's longitude 0 along the node
         * line (sim.js surfaceOffset). The planet is argp + M past the node,
         * the star is opposite, and the spin turns at the rate M does — so
         * phase = argp + m0 + π. Exact for a circle; eccentricity rocks the
         * star a few degrees either side of noon, which is libration, and
         * real locked worlds do it too. Upright to the SYSTEM it was not:
         * a world on a 30° orbit had its star wander 30° off its equator
         * every season and its ring with it. */
        b.rotation.period = b.orbit.period;
        b.rotation.tilt = b.orbit.inc;
        b.rotation.az = b.orbit.lan;
        b.rotation.phase = b.orbit.argp + b.orbit.m0 + Math.PI;
      } else if (b.kind === 'planet' && b.tipped) {
        b.rotation.tilt = r.range(80, 100) * DEG;   // on its side
      }
    }
  }

  /* --- magnetosphere ----------------------------------------------------
   * A seeded magnetic field per world (2026-11-10), in its OWN substream so
   * adding it did not move a single planet, moon, rotation or pad (the
   * suite proves it with opts.noMagnetosphere). Dipole only: a strength
   * 0..1 (1 = a strong gas-giant field), the tilt of the magnetic axis off
   * the spin axis, and the azimuth it leans toward in the spin frame (which
   * turns with the planet's phase, so the field rides the rotation).
   * `activity` is how hard the star drives it, which sets how bright and
   * how wide the aurorae burn.
   *
   * Physics, roughly: giants have deep conducting layers and always have
   * one (ice giants with the big Uranus/Neptune tilt); a rock needs a
   * molten core that is still stirring, so it is a per-type chance, less
   * for slow or tidally locked worlds and more for fast spinners. A moon
   * with a trace of air may carry a weak one. A field with no air over it
   * is still a field (the magnetometer reads it) but burns no aurora.
   * Plain `null` means none at all. */
  var MAG_CHANCE = {
    terran: 0.75, ocean: 0.70, tundra: 0.50, desert: 0.25,
    molten: 0.35, iceball: 0.10, rocky: 0.20
  };
  function buildMagnetospheres(sys, base) {
    var mr = base.fork('magnetosphere');
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'planet' && b.kind !== 'moon') continue;
      var r = mr.fork('mag-' + b.id);
      // Draw everything first, in a fixed order, so the stream reads the
      // same whichever branch a world then takes.
      var roll = r.next(), s = r.next(), t = r.next(), az = r.angle(), act = r.next();
      var strength = 0, tilt = 0, has = false;
      if (b.type === 'gasGiant') {
        has = true; strength = 0.7 + 0.3 * s; tilt = t * 12 * DEG;
      } else if (b.type === 'iceGiant') {
        has = true; strength = 0.6 + 0.35 * s; tilt = (40 + 20 * t) * DEG;
      } else if (b.kind === 'moon') {
        var air = b.atmosphere && b.atmosphere.rho0 > 0;
        if (air && roll < 0.15) { has = true; strength = 0.1 + 0.25 * s; tilt = t * 20 * DEG; }
      } else {
        var p = MAG_CHANCE[b.type] || 0;
        var per = b.rotation ? Math.abs(b.rotation.period) / 3600 : 24;
        var spin = per < 14 ? 1.2 : (per > 50 ? 0.7 : 1);
        if (b.tidallyLocked) spin *= 0.5;
        if (roll < p * spin) {
          has = true;
          strength = Math.min(0.75, (0.25 + 0.5 * s) * (b.tidallyLocked ? 0.6 : 1) * (per < 14 ? 1.2 : 1));
          tilt = t * 25 * DEG;
        }
      }
      if (!has) { b.magnetosphere = null; continue; }
      var ins = b.insolation > 0 ? b.insolation : 1;
      b.magnetosphere = {
        strength: strength,
        tilt: tilt,
        az: az,
        activity: Math.max(0.3, Math.min(1, 0.45 + 0.35 * Math.log10(ins + 0.1) + 0.2 * act))
      };
    }
  }

  /* Where people build on a twilight world. Runs after buildRotations, no
   * draws: each pad keeps its rolled position and is folded into the
   * strip. A terminator pad goes to longitude ±90° (the ring, given the
   * phase set above), keeping its latitude, since the ring runs pole to
   * pole; an equator pad keeps its longitude and has its latitude squeezed
   * into the band. A little of the original roll survives in each so two
   * pads on one world do not land on top of each other. */
  function settleTwilightPads(sys) {
    for (var i = 0; i < sys.bodies.length; i++) {
      var w = sys.bodies[i];
      if (w.kind !== 'planet') continue;
      if (w.habitableBand !== 'terminator' && w.habitableBand !== 'equator') continue;
      for (var c = 0; c < w.children.length; c++) {
        var pad = w.children[c];
        if (!pad.surface) continue;
        if (w.habitableBand === 'terminator') {
          var l = ((pad.lon % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          var side = l < Math.PI ? 1 : -1;               // dawn or dusk edge
          var jitter = (l % Math.PI) / Math.PI - 0.5;    // -0.5..0.5
          /* A touch sunward of 90°, where the star is low but up — the
           * middle of the ring as the shader paints it (gl.js). */
          pad.lon = side * (Math.PI / 2 - TWILIGHT_PAD_SUNWARD) + jitter * 0.12;
        } else {
          pad.lat = pad.lat * 0.15;                      // inside ~±12°
        }
      }
    }
  }

  /* --- inland: no shaft under the sea (2026-11-02) ----------------------
   * Astra: "placement needs to not ignore coastlines. All planetside ports
   * should be set up far enough inland that no underground geometry
   * protrudes into the water." The pads were rolled anywhere on their
   * world and the sea was never asked: over the 450 kawartha systems, 302
   * of the 465 pads on a world with a sea (or a lava sea) had shaft and
   * hangar at least partly in it - Kestrel Pads and Terminus Groundport
   * among them. 185 now move; 117 have nowhere dry to go (below).
   *
   * THE FOOTPRINT is a circle, because the port's heading is the model's
   * business and not decided here: INLAND_FOOT pad radii about the pad
   * centre. That is the furthest any part of anything a ground port can be
   * - measured from the art, every vertex of every ground site model (the
   * widest is runway-city-site-s, 1.41 pad radii from its origin; the
   * underground tunnel is 1.35, the procedural shed's corner 0.75, the
   * walk-deck plan 81 m, inside every one of them) - rounded up. Taking
   * the worst model rather than this port's own keeps the answer the same
   * with or without a renderer loaded, which it has to be: the same seed
   * is the same universe in node and in the browser alike. ground.test
   * re-measures the art against INLAND_FOOT, so a wider model fails there.
   *
   * DRY means Weather.dryAt at every sample: sea level plus the shader's
   * soft edge plus the most its ground crinkle can move a coast (the
   * margin is argued there). Samples: the centre, eight at half the
   * radius, sixteen on the rim - under 0.2 km apart, where the CPU field
   * cannot change by a tenth of the slack in between (measured against a
   * 400-point disc; ground.test repeats it).
   *
   * MOVING: a pad that fails goes to the NEAREST site that is dry, in its
   * twilight band if it has one, and clear of the world's other pads. Found
   * by branch and bound over the cube-sphere, best first by distance: a cell
   * whose centre stands more than INLAND_SLOPE x its radius below the floor
   * cannot hold a dry point and is dropped, the rest are split down to
   * INLAND_LEAF_KM; a cell centre that passes the whole footprint test goes
   * back on the heap at its exact distance, and the first of those off the
   * heap is the answer. A first draft walked rings outward instead, and
   * took twenty times as long to build the galaxy (0.9 s to 20 s - wars.js
   * builds every system at once), most of it searching worlds with no dry
   * ground at all end to end; it also stepped past small dry patches once
   * its rings grew coarse. No draws, so nothing else in any seed moves, and
   * a pad that was already dry is not touched at all.
   *
   * NOWHERE DRY ENOUGH: the pad stays where it was rolled, flagged
   * `coastal` with the reason, until Astra decides what such a world gets
   * (CHANGELOG has the numbers). */
  var INLAND_FOOT = 1.45;          // pad radii - see above
  /* The finest cell the search splits to: a quarter of a kilometre, or
   * 0.002 rad of arc on a world big enough that a quarter kilometre would
   * be millions of cells. The elevation field's finest octave is about
   * 0.046 rad across, so 0.002 is a twentieth of it; measured over the 40
   * seeds, 0.001, 0.002 and 0.003 put every pad in the same place, 0.005
   * began to move them. (A leaf in kilometres alone took one system 8.6 s,
   * on a 6,000 km world.) */
  var INLAND_LEAF_KM = 0.25;
  var INLAND_LEAF_RAD = 0.002;
  /* How fast the elevation field can change, per radian of arc, which is
   * what lets a cell be dropped unopened. The field is a function of
   * direction alone (Weather.elevationAt never reads the radius), so it is
   * one number for every world: over 600,000 points on 300 worlds the
   * median was 0.57, the 99.99th percentile 4.52, the steepest 6.04. The
   * analytic bound of the warped fbm is about 200 and would prune nothing.
   * 4.5 is the 99.99th percentile, and what it trades is time, not
   * answers: over all 450 kawartha systems, bounds of 3, 4.5, 6.5 and 8
   * put every one of the 302 pads that move or are flagged in exactly the
   * same place, and 8 takes the galaxy's build from 0.9 s to 3.9 s where
   * 4.5 takes it to 2.0. On ground steeper than any measured the search
   * could pass over a dry spot for a further one - never settle on a wet
   * one, because the footprint test at the answer is exact. */
  var INLAND_SLOPE = 4.5;
  /* "Nearest" to within a leaf and 2% of the distance (see the loop). */
  var INLAND_NEAR_FRAC = 0.02;
  var INLAND_SEP = 3.0;            // pad radii each: two towns (portBlocks reach 3) clear
  /* Exactly the strip settleTwilightPads folds a pad into and no wider:
   * latitude squeezed by 0.15 from the generator's own +-1.45, longitude
   * its +-0.06 of jitter about the ring. twilight.test holds pads to these
   * (0.23 and 0.07), and its sun-height check - the star low over a ring
   * pad all year - is the reason the ring cannot simply be widened. */
  var TWILIGHT_BAND_LAT = 1.45 * 0.15;
  var TWILIGHT_RING_LON = 0.06;

  function inlandWeather() {
    return global.Weather || (typeof require !== 'undefined' ? require('./weather.js') : null);
  }
  function qOfLatLon(lat, lon) {
    var c = Math.cos(lat);
    return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)];
  }
  function latLonOfQ(q) {
    var lon = Math.atan2(q[1], q[0]);
    if (lon < 0) lon += 2 * Math.PI;
    return { lat: Math.asin(Math.max(-1, Math.min(1, q[2]))), lon: lon };
  }
  /* North and east at q, in the untilted lat/lon frame. */
  function tangentsAt(q) {
    var e = [-q[1], q[0], 0], el = Math.hypot(e[0], e[1]);
    if (el < 1e-9) { e = [0, 1, 0]; el = 1; }
    e = [e[0] / el, e[1] / el, 0];
    var n = [q[1] * e[2] - q[2] * e[1], q[2] * e[0] - q[0] * e[2], q[0] * e[1] - q[1] * e[0]];
    return { n: n, e: e };
  }
  function stepFrom(q, tg, ang, bear) {
    var ca = Math.cos(ang), sa = Math.sin(ang), cb = Math.cos(bear), sb = Math.sin(bear);
    return [q[0] * ca + (tg.n[0] * cb + tg.e[0] * sb) * sa,
            q[1] * ca + (tg.n[1] * cb + tg.e[1] * sb) * sa,
            q[2] * ca + (tg.n[2] * cb + tg.e[2] * sb) * sa];
  }
  var FOOT_RINGS = [[0.5, 8], [1.0, 16]];
  /* Every sample of a footprint of `rf` km about q on `world`, dry? */
  function footprintDry(W, world, q, rf) {
    var ll = latLonOfQ(q);
    if (!W.dryAt(world, W.padDir(world, ll.lat, ll.lon))) return false;
    var tg = tangentsAt(q);
    for (var r = 0; r < FOOT_RINGS.length; r++) {
      var ang = rf * FOOT_RINGS[r][0] / world.radius, n = FOOT_RINGS[r][1];
      for (var k = 0; k < n; k++) {
        var s = latLonOfQ(stepFrom(q, tg, ang, 2 * Math.PI * k / n));
        if (!W.dryAt(world, W.padDir(world, s.lat, s.lon))) return false;
      }
    }
    return true;
  }
  function inlandFootKm(pad) { return INLAND_FOOT * (pad.radius || 0.24); }

  function placeInland(sys) {
    var W = inlandWeather();
    if (!W || !W.dryAt || !W.padDir) return;
    for (var i = 0; i < sys.bodies.length; i++) {
      var w = sys.bodies[i];
      if (w.kind !== 'planet' && w.kind !== 'moon') continue;
      if (W.digFloor(w) === null) continue;
      var pads = w.children.filter(function (c) { return c.surface && typeof c.lat === 'number'; });
      for (var j = 0; j < pads.length; j++) movePadInland(W, w, pads[j], pads);
      delete w._inlandNone;
    }
  }

  function movePadInland(W, w, pad, pads) {
    var rf = inlandFootKm(pad), R = w.radius;
    var q0 = qOfLatLon(pad.lat, pad.lon);
    if (footprintDry(W, w, q0, rf)) return;          // untouched, bit for bit
    var band = w.kind === 'planet' ? w.habitableBand : null;
    var ringLon = null;
    if (band === 'terminator') {
      var l = ((pad.lon % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      ringLon = (l < Math.PI ? 1 : -1) * (Math.PI / 2 - TWILIGHT_PAD_SUNWARD);
    }
    var others = pads.filter(function (o) { return o !== pad; });
    /* A world already searched end to end, in this band, for a footprint no
     * bigger than this one, without the other pads standing in the way of
     * anything: nothing was dry, and nothing will be. Two pads on one ocean
     * world is the common case, and the search is the expensive part. */
    var memo = w._inlandNone || [];
    for (var mi = 0; mi < memo.length; mi++) {
      if (memo[mi].ring === ringLon && memo[mi].band === band && memo[mi].rf <= rf) { markCoastal(W, w, pad, band); return; }
    }
    var sepHit = false;
    function allowed(q, ll) {
      if (Math.abs(ll.lat) > 1.45) return false;
      if (band === 'equator' && Math.abs(ll.lat) > TWILIGHT_BAND_LAT) return false;
      if (ringLon !== null) {
        var dl = Math.atan2(Math.sin(ll.lon - ringLon), Math.cos(ll.lon - ringLon));
        if (Math.abs(dl) > TWILIGHT_RING_LON) return false;
      }
      for (var o = 0; o < others.length; o++) {
        var qo = qOfLatLon(others[o].lat, others[o].lon);
        var cosg = q[0] * qo[0] + q[1] * qo[1] + q[2] * qo[2];
        var km = Math.acos(Math.max(-1, Math.min(1, cosg))) * R;
        if (km < INLAND_SEP * ((pad.radius || 0) + (others[o].radius || 0))) { sepHit = true; return false; }
      }
      return true;
    }
    var floor = W.digFloor(w);
    var elevAt = function (q) { var ll = latLonOfQ(q); return W.elevationAt(w, W.padDir(w, ll.lat, ll.lon)); };
    /* Can any point of a cell with centre c and angular radius rad be in
     * the band at all? Cheap, and only ever says no when it is sure. */
    var bandNear = function (c, rad) {
      var lat = Math.asin(Math.max(-1, Math.min(1, c[2])));
      if (Math.abs(lat) - rad > 1.45) return false;
      if (band === 'equator' && Math.abs(lat) - rad > TWILIGHT_BAND_LAT) return false;
      if (ringLon !== null) {
        /* The ring is a lune |dlon| <= TWILIGHT_RING_LON about one half of
         * a meridian: no further than that from the meridian's plane, and
         * on the ring's own side of the axis. */
        var mx = -Math.sin(ringLon), my = Math.cos(ringLon);
        var off = Math.asin(Math.min(1, Math.abs(c[0] * mx + c[1] * my)));
        if (off - rad > TWILIGHT_RING_LON) return false;
        if (c[0] * Math.cos(ringLon) + c[1] * Math.sin(ringLon) < -Math.sin(rad)) return false;
      }
      return true;
    };
    var clampToBand = function (q) {
      var ll = latLonOfQ(q), lat = ll.lat, lon = ll.lon;
      var latMax = band === 'equator' ? TWILIGHT_BAND_LAT : 1.45;
      lat = Math.max(-latMax, Math.min(latMax, lat));
      if (ringLon !== null) {
        var dl = Math.atan2(Math.sin(lon - ringLon), Math.cos(lon - ringLon));
        if (Math.abs(dl) > TWILIGHT_RING_LON) lon = ringLon + (dl < 0 ? -1 : 1) * TWILIGHT_RING_LON;
      }
      if (lat === ll.lat && lon === ll.lon) return q;
      return qOfLatLon(lat, lon);
    };
    var leaf = Math.max(INLAND_LEAF_KM / R, INLAND_LEAF_RAD);
    var heap = [], serial = 0;
    var push = function (key, item) { item.k = key; item.s = serial++; heap.push(item); heapUp(heap, heap.length - 1); };
    for (var f = 0; f < 6; f++) pushCell(f, -1, -1, 1, 1);
    function pushCell(face, u0, v0, u1, v1) {
      var c = cubeDir(face, (u0 + u1) / 2, (v0 + v1) / 2);
      var rad = 0, corners = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]];
      for (var ci = 0; ci < 4; ci++) {
        var p = cubeDir(face, corners[ci][0], corners[ci][1]);
        rad = Math.max(rad, angleBetween(c, p));
      }
      if (!bandNear(c, rad)) return;
      var e = elevAt(c);
      if (e + INLAND_SLOPE * rad < floor) return;          // nothing dry in here
      push(Math.max(0, angleBetween(q0, c) - rad), { cell: [face, u0, v0, u1, v1], c: c, rad: rad, e: e });
    }
    /* NEAREST TO WITHIN a leaf and INLAND_NEAR_FRAC of the distance: once a
     * site is in hand, a cell that could at best beat it by less than that
     * is not opened. Without this every cell inside dry ground near the
     * answer has a lower bound under the answer's own distance and is split
     * all the way down to leaves before the answer is accepted (measured: a
     * single system took 8.6 s). */
    var best = null;
    while (heap.length) {
      var it = heapPop(heap);
      if (it.point) { if (!best || it.k < best.k) best = it; break; }
      if (best && it.k >= best.k - (leaf + INLAND_NEAR_FRAC * best.k)) break;
      /* The candidate is the cell's centre, CLAMPED INTO THE BAND. A cell
       * straddling the band's edge with its centre outside used to yield
       * no candidate and be split to leaves all along the edge - thousands
       * of kilometres of it on a terminator ring, 4.4 million elevation
       * calls for one system. Clamped, it offers the nearest in-band point
       * it holds, and the search can stop. */
      var cq = clampToBand(it.c);
      /* The centre's own elevation is already known: an unclamped centre
       * below the floor is no candidate, without asking the field again. */
      if (cq === it.c && it.e < floor) cq = null;
      if (cq && angleBetween(cq, it.c) <= it.rad && allowed(cq, latLonOfQ(cq)) && footprintDry(W, w, cq, rf)) {
        var dk = angleBetween(q0, cq);
        if (!best || dk < best.k) best = { k: dk, c: cq };
        push(dk, { point: true, c: cq });
      }
      if (it.rad > leaf) {
        var cl = it.cell, um = (cl[1] + cl[3]) / 2, vm = (cl[2] + cl[4]) / 2;
        pushCell(cl[0], cl[1], cl[2], um, vm); pushCell(cl[0], um, cl[2], cl[3], vm);
        pushCell(cl[0], cl[1], vm, um, cl[4]); pushCell(cl[0], um, vm, cl[3], cl[4]);
      }
    }
    if (best) {
      var ll = latLonOfQ(best.c);
      /* Where it was rolled, kept: the test suite and the CHANGELOG read
       * it, and a future sea-platform port would start from it.
       * Additive - nothing that predates this reads it. */
      pad.movedInland = { lat: pad.lat, lon: pad.lon, km: best.k * R };
      pad.lat = ll.lat; pad.lon = ll.lon;
      return;
    }
    if (!sepHit) (w._inlandNone = memo).push({ ring: ringLon, band: band, rf: rf });
    markCoastal(W, w, pad, band);
  }
  /* A point on cube face `f` (+x -x +y -y +z -z) at face coordinates
   * u, v in [-1, 1], projected onto the sphere. The cells are bounded by
   * great circles, so each is convex and its furthest point from its
   * centre is a corner: the radius pushCell takes is exact. */
  function cubeDir(f, u, v) {
    var x, y, z;
    switch (f) {
      case 0: x = 1; y = u; z = v; break;
      case 1: x = -1; y = -u; z = v; break;
      case 2: x = -u; y = 1; z = v; break;
      case 3: x = u; y = -1; z = v; break;
      case 4: x = -v; y = u; z = 1; break;
      default: x = v; y = u; z = -1;
    }
    var l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  }
  function angleBetween(a, b) {
    /* atan2 of |a x b| and a.b: accurate at the tiny angles the leaves are,
     * where acos of a dot product is all rounding. */
    var cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0];
    return Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
  }
  /* A binary min-heap on (k, then insertion order): the order is total, so
   * ties break the same way on every machine. */
  function heapLess(h, i, j) { return h[i].k < h[j].k || (h[i].k === h[j].k && h[i].s < h[j].s); }
  function heapUp(h, i) {
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (!heapLess(h, i, p)) break;
      var t = h[i]; h[i] = h[p]; h[p] = t; i = p;
    }
  }
  function heapPop(h) {
    var top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      var i = 0;
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < h.length && heapLess(h, l, m)) m = l;
        if (r < h.length && heapLess(h, r, m)) m = r;
        if (m === i) break;
        var t = h[i]; h[i] = h[m]; h[m] = t; i = m;
      }
    }
    return top;
  }
  /* ---- SEA PLATFORMS: WHICH PORTS (2026-11-02) ---------------------------
   * Every pad placeInland flagged coastal on WATER - the ocean worlds,
   * which have no land at all, and the terran twilight worlds whose band
   * never clears the sea - is rebuilt as a sea platform where it was
   * rolled. A coastal flag on LAVA is not water and keeps its flag (over
   * the kawartha galaxy there are none: every molten pad found a dry site;
   * the case is handled rather than assumed).
   *
   * THE PORT KEEPS ITS IDENTITY: id, name, radius, faction, and everything
   * built later from those - the market, the missions, the timetable, a
   * save's references. What changes is what it is built as, and those
   * fields only. `underground` goes false whatever was rolled: a platform
   * is not a hole, and every branch in the game that asks it means a shaft.
   * The rolled value is kept as `seaRolledUnderground`, additive.
   *
   * No draws. Nothing about any other port changes (ground.test generates
   * with and without the pass and compares). */
  function makeSeaPlatforms(sys) {
    var W = inlandWeather();
    if (!W || !W.terrainOf) return;
    (sys.bodies || []).forEach(function (w) {
      if (w.kind !== 'planet' && w.kind !== 'moon') return;
      if (W.terrainOf(w).lava) return;
      /* A DESERT's "sea" is a dry salt basin, ground to dig in (Astra: "a
       * dry salt flat has a buried port, water has a floating, pontoon-
       * stabilized port"). placeInland never flags one (Weather.digFloor
       * is null there), and this says so rather than relying on it. */
      if (w.type === 'desert') return;
      (w.children || []).forEach(function (pad) {
        if (!pad.surface || !pad.coastal) return;
        makeSeaPlatform(pad, w, sys);
      });
    });
  }
  function makeSeaPlatform(pad, w, sys) {
    pad.seaPlatform = true;
    pad.seaRolledUnderground = !!pad.underground;
    pad.platformWhy = (pad.coastalWhy || 'no dry ground') + '; built as a sea platform instead';
    delete pad.coastal;
    delete pad.coastalWhy;
    pad.underground = false;
    pad.typeName = 'Sea Platform';
    pad.shaftDepth = 0;
    /* The port's TRUE position is the deck centre over the sea - the
     * berths are hung off the sea surface (portEntrance, elevation 0) like
     * every surface port, so this is only what distances and the capture
     * envelope measure from. */
    pad.elevation = SEA_DECK_KM;
    pad.color = '#9fe3ff';
    /* An open field's envelope and speed, not a deep bay's: the domes are
     * open sky until the last few metres. */
    pad.dockCaptureRadius = Math.max(pad.radius * 6, 2.5);
    pad.dockMaxSpeed = 0.030;
    pad.seaCity = seaCitySite(pad, sys);
  }

  /* ---- THE CITY A SEAPORT STANDS OFF (2026-12-29) ------------------------
   *
   * Astra: "Seaports should be set off the coast of a city port as well."
   *
   * MEASURED FIRST (doctrine 6), over all 512 kawartha systems, and the
   * answer decided the shape. A port is a sea platform only BECAUSE
   * placeInland found it no dry ground, so of 238 platforms 201 are on
   * worlds with no land at all and the other 37 on twilight worlds whose
   * band is all sea (nearest dry ground 746 to 6,540 km off, outside the
   * band); five share a world with a land port, the nearest 6,800 km away.
   * And from the land side: the elevation field is planet-scale, so the
   * narrowest strip between ground dry enough to dig in (Weather.dryAt)
   * and open sea is 37 km on any world and about 90 on a typical one - the
   * nearest open water to any of the 331 cities on a world with sea is
   * 47 km. A deck 28 m up sees 12 to 20 km. No land city can ever be in
   * sight of a platform, and no platform has one to stand off.
   *
   * So the city is afloat, like the port: a town on pontoons a few
   * kilometres over the water, in plain sight from every pad, for the
   * shuttles and the boats to run to. THE PORT DOES NOT MOVE - not its
   * site, its id, its name or its market - so nothing a save, a mission
   * or the timetable holds can be wrong afterwards.
   *
   * FOUR KILOMETRES, centre to centre, and each end of that is a
   * measurement. Not nearer: the capture envelope is 2.5 km (above; pad
   * radii run 0.10 to 0.24 km, so six of them never exceed it) and ships
   * turned away from a full deck hold within 0.8 km of the rig's middle
   * (sim.js, the SEA_OFF branch), so at four the town's nearest edge is a
   * kilometre clear of the envelope and of anything arriving. Not further: the port is drawn whichever
   * way you face out to ten kilometres (main.js SEA_PORT_SEEN_KM), and on
   * the smallest world that has a platform (2,512 km) the sea's horizon
   * from the deck is 11.9 km - at four, the town's own decks are above it
   * on every world, not just its towers.
   *
   * NO DRAWS. The bearing and the town's seed are a hash of the system's
   * seed and the port's id, so the pass still takes nothing from any stream, and the same port
   * has the same town in every run. Additive: nothing that predates this
   * reads `seaCity`, and a system built without it (an old fixture) has
   * no town and nothing that minds.
   *
   * The table, in KILOMETRES in the port's own frame (east, north, the
   * frame seaPad's x and y are in):
   *   x, y     the town's centre off the port's;
   *   r        its reach about that centre - every deck is inside it;
   *   bearing  the way from the port to the town, radians from east;
   *   seed     0..1, what Render.seaCityMesh lays the town out from.
   * Gen.seaCity(port) answers with it, plus the two places traffic wants,
   * in the same frame: `quay`, the boat landing on the town's port-facing
   * side at the water, and `pad`, the shuttle deck over the town's middle
   * with `padZ` its height off the sea. */
  var SEA_CITY_KM = 4.0;            // centre to centre
  var SEA_CITY_R = 0.50;            // the town's reach: its breakwaters' ends are at 0.48
  var SEA_CITY_QUAY = 0.40;         // the boat landing, out from its centre toward the port
  var SEA_CITY_PAD_Z = 0.060;       // the shuttle deck, above the sea
  function seaCityHash(id) {
    var s = 'sea-city|' + String(id), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    /* Stirred to the end (murmur3's finaliser): port ids differ in their
     * last character or two ('b36', 'b39'), FNV alone leaves that in a few
     * bits, and the first cut of this put 16 of 53 towns in one octant. */
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
    return h >>> 0;
  }
  function seaCitySite(pad, sys) {
    /* The system's seed with the id: ids are per system ('b36' is a port
     * in dozens of them), and on the id alone all of those towns stood on
     * the same bearing in the same layout. */
    var key = String(sys && sys.seed !== undefined ? sys.seed : '') + '|' + pad.id;
    var h = seaCityHash(key), h2 = seaCityHash('layout|' + key);
    var bearing = h / 4294967296 * 2 * Math.PI;
    return { x: Math.cos(bearing) * SEA_CITY_KM, y: Math.sin(bearing) * SEA_CITY_KM,
             r: SEA_CITY_R, bearing: bearing, seed: h2 / 4294967296 };
  }
  function seaCity(port) {
    var c = port && port.seaPlatform && port.seaCity;
    if (!c) return null;
    var ux = Math.cos(c.bearing), uy = Math.sin(c.bearing);
    return { x: c.x, y: c.y, r: c.r, bearing: c.bearing, seed: c.seed, dist: Math.hypot(c.x, c.y),
             quay: { x: c.x - ux * SEA_CITY_QUAY, y: c.y - uy * SEA_CITY_QUAY },
             pad: { x: c.x, y: c.y }, padZ: SEA_CITY_PAD_Z };
  }

  function markCoastal(W, w, pad, band) {
    pad.coastal = true;
    pad.coastalWhy = 'no ground on ' + (w.name || 'its world') + ' stands far enough above the ' +
      (W.terrainOf(w).lava ? 'lava' : 'sea') + ' to hold its shaft and hangar' +
      (band ? ' inside the habitable ' + (band === 'terminator' ? 'ring' : 'band') : '') +
      ' - left where it was rolled';
  }

  /* --- factions ---------------------------------------------------------
   * Tags only, for now, and deliberately so. Every port and every ship
   * carries a faction id, a name and a colour; nothing yet reads standing,
   * enforces law, or owns territory. The point of putting the hooks in now
   * is that adding reputation later becomes a change to one system rather
   * than a change to traffic generation, patrol assignment, port markets
   * and the HUD all at once.
   *
   * Pirates are the exception that proves the shape: they get the reserved
   * 'outlaw' faction, which no port belongs to, so "whose side is that ship
   * on" already has an answer everywhere it is asked. */
  /* Two syllables each (Astra, 2026-10-14) — the name is two, the title is
   * two, and "Thalis Concord" says it in four. Directorate, Assembly,
   * Authority, Protectorate and Commonwealth went for being long; League
   * for being one. Twelve still, though the count does not matter to the
   * stream: a pick is one draw whatever the list's length. */
  var FACTION_STEM = ['Concord', 'Compact', 'Union', 'Empire', 'Mandate',
                      'Charter', 'Order', 'Combine', 'Kingdom', 'Conclave',
                      'Council', 'Accord'];
  var FACTION_COLORS = ['#7fb2ff', '#c9a2ff', '#7fd6c0', '#ffc46b', '#ff9fb0', '#9ad87f'];

  /* Names for the powers that are not majors (galaxy.js draws them).
   *
   * A syndicate does not call itself an Authority or a Protectorate, and a
   * three-system polity does not call itself a Commonwealth. Separate word
   * lists because the name is doing real work: it is the only thing telling
   * you, on the chart, what KIND of thing owns that pocket. */
  /* ONE WORD, DELIBERATELY. The other stem lists are variety; this one is
   * an institution. Every galaxy's pirates are "<somewhere> Syndicate" and
   * the player learns the word once, the way you learn what a Protectorate
   * is — the proper name changes between seeds, the noun never does. It
   * also reads correctly: a syndicate is an organisation with interests and
   * arrangements, which is what these people are, rather than a mob. */
  var PIRATE_STEM = ['Syndicate'];
  var MINOR_STEM  = ['Reach', 'Enclave', 'Holdfast', 'March', 'Free Port',
                     'Territories', 'Claim', 'Waystation', 'Remnant', 'Verge'];

  var OUTLAW = { id: 'outlaw', name: 'Unaligned', color: '#ff7a6b', outlaw: true };

  /* opts.faction, when given, is this system's GALACTIC owner — a real
   * faction object shared across every system that star's region controls
   * (see galaxy.js: territory is decided once, galaxy-wide, by nearest
   * capital). opts.allFactions is the full up-to-3 roster, so a contested
   * world can fly a genuine neighbouring flag instead of an invented one.
   * With no opts (a bare seed, a test, a tool with no galaxy behind it)
   * this falls back to the original behaviour: 2-4 factions rolled fresh
   * for this system alone. That fallback is deliberately byte-identical to
   * the pre-galaxy code path — nothing that calls generateSystem(seed)
   * with one argument should ever see a different result. */
  function buildFactions(sys, base, opts) {
    opts = opts || {};
    var fr = base.fork('factions');
    var worlds = sys.bodies.filter(function (b) {
      return b.kind === 'planet' && b.children.some(isStation);
    });
    var list, i;
    /* The syndicate, if the galaxy named one. Pirates have always used the
     * reserved id 'outlaw'; galaxy.js now hands that id a real name, a
     * colour and territory, so every `faction === 'outlaw'` test in combat,
     * traffic and the HUD keeps working and simply starts resolving to a
     * power instead of to the word "Unaligned". */
    var pirate = null;
    var all = opts.allFactions || [];
    for (i = 0; i < all.length; i++) if (all[i].id === 'outlaw') { pirate = all[i]; break; }
    if (!pirate) pirate = OUTLAW;

    if (opts.faction) {
      /* Rivals for a contested world are the powers that could plausibly
       * fly a flag over a port. The syndicate is excluded from that pool
       * BECAUSE IT IS THE OWNER OR IT IS NOWHERE: pirates do not quietly
       * hold one dock in somebody else's system, they hold systems. Where
       * they are the owner they are `opts.faction` and this filter never
       * sees them. */
      var others = all.filter(function (f) {
        return f.id !== opts.faction.id && !f.outlaw;
      });
      list = [opts.faction].concat(others);
    } else {
      var n = Math.max(1, Math.min(worlds.length, fr.int(2, 4)));
      list = [];
      for (i = 0; i < n; i++) {
        list.push({
          id: 'f' + i,
          name: makeFactionName(fr) + ' ' + fr.pick(FACTION_STEM),
          color: FACTION_COLORS[i % FACTION_COLORS.length],
          outlaw: false
        });
      }
    }
    sys.factions = list;
    sys.outlaw = pirate;
    sys.factionById = { outlaw: pirate };
    for (i = 0; i < list.length; i++) sys.factionById[list[i].id] = list[i];

    /* A world belongs to one faction (its galactic owner, if there is one);
     * its ports normally follow, but one world in six is contested and its
     * ports answer to a rival flag instead. Owner/rival selection is
     * written so the legacy no-galaxy path produces EXACTLY the same
     * assignment as before (verified: rivals[w % rivals.length] lands on
     * the same faction list[(w+1) % list.length] always picked). */
    for (var w = 0; w < worlds.length; w++) {
      var owner = opts.faction || list[w % list.length];
      worlds[w].faction = owner.id;
      var rivals = list.filter(function (f) { return f.id !== owner.id; });
      /* One world in six is contested and its ports answer to a rival flag.
       *
       * In a PIRATE HOLD that rate is much higher, and it is the whole
       * reason a hold is somewhere you can do business rather than a
       * no-go region. The syndicate trades with the factions whose law it
       * is outside of, and a flagged port is where that trade physically
       * happens — a legitimate front door with a legitimate harbourmaster,
       * standing in a system the syndicate owns. Drop this and pirate
       * space becomes a wall instead of a market. */
      var heldHere = !!(opts.faction && opts.faction.id === 'outlaw');
      var contested = rivals.length > 0 && fr.chance(heldHere ? 0.50 : 0.16);
      var rival = contested ? rivals[w % rivals.length] : null;
      var ports = worlds[w].children.filter(isStation);
      for (var p = 0; p < ports.length; p++) {
        ports[p].faction = (contested && p > 0) ? rival.id : owner.id;
      }
      worlds[w].contested = !!contested;
    }
    // Anything that somehow missed out (a port above a moon, say) gets the
    // first faction rather than an undefined one.
    sys.bodies.forEach(function (b) {
      if (isStation(b) && !b.faction) b.faction = list[0].id;
    });
  }

  /* --- government & crime -------------------------------------------------
   * One government per SYSTEM, not per faction — the same faction can
   * administer a tightly-run core world and a barely-governed frontier one,
   * which is more interesting than "every Alliance system is a democracy".
   *
   * `crime` is a 0-100 PERMISSIVITY score: higher means the law looks the
   * other way more often (lower search chance later, in the scan mechanic)
   * but also means less policing keeps you safe, so the risk to your life
   * goes up with it, not down. It is deliberately NOT read off the
   * government type alone: crime = government's base tendency, nudged by
   * how developed the system actually is, plus real noise. That noise is
   * the whole point of "not all low-tech systems are high crime" — a
   * Technocracy rolls low on average, but a bad roll or a rich outpost of
   * one can still land anywhere in the range.
   *
   * `lowTechBias` similarly only WEIGHTS which government gets picked
   * (a poor world more often ends up Feudal than Technocracic) — it never
   * decides it outright, for the same reason. */
  /* TWO AXES, NOT ONE.
   *
   * `crimeScore` used to be rolled straight off a single per-government
   * number, and it conflated two things that are not the same and that the
   * player needs to tell apart:
   *
   *   VIOLENCE   — crime the pirates actually run. Raids, hijackings, the
   *                muscle. It makes a system DANGEROUS.
   *   CORRUPTION — what the mafia operates. Bought officials, bought
   *                witnesses, bought verdicts. It makes a system BUYABLE.
   *
   * The clearest way to see that these are different axes is an Anarchy.
   * It is the most lawless place on the table and it is very nearly the
   * least corrupt — not because anyone there is honest, but because
   * corruption requires an institution to corrupt. There is nobody to
   * bribe and, more to the point, nobody who could make a bribe STICK. Pay
   * a witness off in an anarchy and you have simply given a stranger your
   * money. A Patronage state is the mirror image: enforcement is real and
   * competent, and everything in it has a price.
   *
   * That distinction is load-bearing, not flavour. Buying a witness's
   * silence (see `hushWitness` in combat.js) is priced and made reliable by
   * CORRUPTION alone. Whether you get shot at on the way in is VIOLENCE.
   * A single "crime" number could not tell you which kind of trouble you
   * were flying into.
   *
   * PERMISSIVITY — still `sys.crimeScore`, still the number the scan
   * mechanic and everything downstream reads — is now derived from both,
   * as a probabilistic OR: enforcement fails if there is no state to
   * enforce OR if the state has been paid not to.
   *
   *     permissivity = 100 - (100 - violence) * (100 - 0.55*corruption)/100
   *
   * Corruption is weighted at 0.55 because a bought state still enforces
   * against everyone who did not pay, so it raises permissivity by less
   * than outright absence does. The per-government pairs below were then
   * SOLVED so that the permissivity each one produces lands on the value
   * that government used to roll directly — the model changed, the
   * distribution did not, and nothing downstream was silently rebalanced.
   * (Measured across 150 systems: median permissivity 38 before, 39 after.)
   *
   * `lowTechBias` is unchanged: it only ever WEIGHTED which government gets
   * picked, and it still does. */
  var GOVERNMENTS = [
    //                                        violence corrupt  lowTechBias   (permissivity)
    { id: 'anarchy',      name: 'Anarchy',      violence: 89, corrupt: 10, lowTechBias: 0.95 }, // 90
    { id: 'feudal',       name: 'Feudal',       violence: 47, corrupt: 72, lowTechBias: 0.85 }, // 68
    { id: 'dictatorship', name: 'Dictatorship', violence: 29, corrupt: 80, lowTechBias: 0.65 }, // 60
    { id: 'patronage',    name: 'Patronage',    violence: 13, corrupt: 88, lowTechBias: 0.55 }, // 55
    { id: 'theocracy',    name: 'Theocracy',    violence: 36, corrupt: 35, lowTechBias: 0.60 }, // 48
    { id: 'confederacy',  name: 'Confederacy',  violence: 17, corrupt: 55, lowTechBias: 0.45 }, // 42
    { id: 'collective',   name: 'Collective',   violence: 26, corrupt: 30, lowTechBias: 0.40 }, // 38
    { id: 'corporate',    name: 'Corporate',    violence:  8, corrupt: 58, lowTechBias: 0.30 }, // 37
    { id: 'cooperative',  name: 'Cooperative',  violence: 17, corrupt: 25, lowTechBias: 0.35 }, // 28
    { id: 'democracy',    name: 'Democracy',    violence:  5, corrupt: 30, lowTechBias: 0.15 }, // 21
    { id: 'technocracy',  name: 'Technocracy',  violence:  4, corrupt: 14, lowTechBias: 0.05 }  // 11
  ];

  /* How much a bought state buys back. See the derivation above. */
  var CORRUPTION_WEIGHT = 0.55;

  function permissivity(violence, corruption) {
    return clamp01to100(Math.round(
      100 - (100 - violence) * (100 - CORRUPTION_WEIGHT * corruption) / 100));
  }
  var GOVERNMENT_BY_ID = {};
  for (var _gi = 0; _gi < GOVERNMENTS.length; _gi++) GOVERNMENT_BY_ID[GOVERNMENTS[_gi].id] = GOVERNMENTS[_gi];

  function clamp01to100(x) { return x < 0 ? 0 : x > 100 ? 100 : x; }

  /* Mean development across this system's ports — the cheapest honest
   * stand-in for "how advanced is this place" that doesn't require a
   * second, independent tech-level generator to keep in sync with the one
   * economy.js already rolls. Must run AFTER buildEconomy: that is what
   * sets port.market.dev. */
  function systemDevelopment(sys) {
    var ports = sys.ports || [];
    if (!ports.length) return 0.3;
    var sum = 0;
    for (var i = 0; i < ports.length; i++) sum += ports[i].market.dev;
    return sum / ports.length;
  }

  /* What a pirate hold does to the place it holds.
   *
   * Not chaos. The syndicate is closer to a mafia than to a mob: it wants
   * a working port with ships coming through, because that is what there
   * is to skim. So a held system is GOVERNED — it is simply governed by
   * people who own the officials rather than by people who answer to them.
   *
   * That is why the weighting below pushes TOWARD the corrupt governments
   * and away from Anarchy. An anarchy would be a syndicate's failure: no
   * institution left to buy, and therefore nothing to sell. */
  /* Two pairs since the split (2026-10-31): the Syndicate owns officials
   * (corruption up, some muscle); a pirate band owns guns (violence well
   * up, and less to buy, because there is less institution left). */
  var SYNDICATE_VIOLENCE = 6;
  var SYNDICATE_CORRUPT  = 22;
  var PIRATE_VIOLENCE    = 26;
  var PIRATE_CORRUPT     = -6;

  function buildGovernment(sys, base, opts) {
    var gr = base.fork('government');
    var dev = systemDevelopment(sys);
    var held = !!(opts && opts.faction && opts.faction.outlaw);
    var band = held && !!opts.faction.pirate;

    // Weight each government by how well its lowTechBias matches this
    // system's actual development, with a floor so nothing is ever
    // impossible — a rich Anarchy or a dirt-poor Technocracy should be
    // rare, not disallowed.
    var weighted = GOVERNMENTS.map(function (g) {
      var align = 1 - Math.abs(g.lowTechBias - (1 - dev));
      var w = 1 + 4 * align * align;
      /* In a hold, a government is worth having in proportion to how
       * buyable it is. Anarchy (corrupt 10) is all but excluded. */
      if (held && !band) w *= 0.4 + 1.6 * (g.corrupt / 100);
      /* A pirate band wants the opposite of an institution to buy: the
       * more violent the government, the more at home it is, and squared
       * so Anarchy is where a band usually lives. */
      if (band) w *= 0.2 + 3.0 * Math.pow(g.violence / 100, 2);
      return { g: g, w: w };
    });
    var total = weighted.reduce(function (s, w) { return s + w.w; }, 0);
    var roll = gr.next() * total;
    var chosen = weighted[weighted.length - 1].g;
    for (var i = 0; i < weighted.length; i++) {
      roll -= weighted[i].w;
      if (roll <= 0) { chosen = weighted[i].g; break; }
    }

    /* Poverty drives VIOLENCE — that was always what the old tech term
     * meant, and it attaches to the right axis now. Corruption does not
     * work that way round: a rich world is not a clean one, it is a world
     * where the bribes are larger, so development nudges it gently UP
     * rather than down. Each axis gets its own noise; they are not two
     * views of one roll. */
    var violence = clamp01to100(chosen.violence + (0.5 - dev) * 40 + gr.gauss(0, 8));
    var corrupt  = clamp01to100(chosen.corrupt  + (dev - 0.5) * 14 + gr.gauss(0, 9));
    if (held) {
      violence = clamp01to100(violence + (band ? PIRATE_VIOLENCE : SYNDICATE_VIOLENCE));
      corrupt  = clamp01to100(corrupt  + (band ? PIRATE_CORRUPT : SYNDICATE_CORRUPT));
    }

    sys.government = chosen;
    sys.violence   = Math.round(violence);
    sys.corruption = Math.round(corrupt);
    /* Still the name every downstream reader knows it by. */
    sys.crimeScore = permissivity(violence, corrupt);
    /* pirateHeld stays true for both, so nothing downstream that means
     * "lawless territory" breaks; heldBy says whose. */
    sys.pirateHeld = held;
    sys.heldBy = !held ? null : band ? 'pirate' : 'syndicate';
    sys.heldById = held ? opts.faction.id : null;
    sys.development = dev;
  }

  /* --- flavour: a travel-guide's idea of the place -----------------------
   * Original Elite paired every system with one flavour line — a native
   * lifeform sketched in a sentence, deliberately absurd ("fuzzy primates"
   * is the actual voice this owes a debt to) — and this game has several
   * planets per system rather than one, so the line goes on each
   * HABITABLE world instead of the system as a whole: the only worlds
   * anyone would ever write a travel guide about.
   *
   * Two lines, not one. `lifeNote` is pure whimsy, seeded and otherwise
   * unconnected to anything else generated here — there is no mechanic
   * riding on what the wildlife is called. `cultureNote` is not: it reads
   * `sys.violence`, `sys.corruption`, `sys.pirateHeld` and the chosen
   * government's `lowTechBias`, all already decided above, and is written
   * to evoke them rather than name them. `government`, `violence` and
   * `corruption` themselves stay exactly what they were — numbers a visit
   * earns you — so this is deliberately the RUMOUR you would have heard
   * before you ever went, not the same fact restated in prose. */
  var LIFE_ADJ = [
    'fuzzy', 'luminous', 'gelatinous', 'burrowing', 'iridescent', 'flightless',
    'translucent', 'armoured', 'migratory', 'nocturnal', 'amphibious',
    'venomous', 'feral', 'semi-aquatic', 'crystalline', 'bioluminescent',
    'chittering', 'many-legged', 'filter-feeding', 'herd-forming', 'solitary',
    'airborne', 'subterranean', 'photosynthetic', 'symbiotic', 'colonial',
    'hive-forming', 'six-limbed', 'shell-backed', 'web-footed'
  ];
  var LIFE_NOUN = [
    'primates', 'kittens', 'eels', 'moths', 'crabs', 'deer', 'toads', 'worms',
    'lemurs', 'jellyfish', 'beetles', 'otters', 'lizards', 'sloths', 'finches',
    'octopuses', 'locusts', 'goats', 'ferrets', 'turtles', 'urchins', 'newts',
    'shrews', 'herons', 'mantises', 'snails', 'voles', 'rays', 'gulls', 'hares'
  ];
  var LIFE_CLAUSE = [
    ' — harmless, but they will not stop watching you.',
    ', prized locally as pets despite the smell.',
    ', which the settlers insist are delicious.',
    ', currently protected by an ordinance nobody enforces.',
    ', which migrate in patterns visible from orbit.',
    ', domesticated generations ago for reasons nobody now remembers.',
    '. A local proverb blames them for everything that goes missing.',
    ', which sing at dawn whether or not anyone asked them to.',
    ', mostly ignored by the people who live alongside them.',
    ', which outnumber the settlers roughly nine to one.'
  ];
  var LIFE_CLAUSE_VIOLENT = [
    ', hunted for sport by whoever currently holds the guns.',
    ', which learned to avoid the shipping lanes faster than the people did.'
  ];
  var LIFE_CLAUSE_CORRUPT = [
    ', officially a protected species and unofficially a delicacy at the harbourmaster’s table.'
  ];

  function lifeNote(sys, rng) {
    var pool = LIFE_CLAUSE.slice();
    if (sys.violence >= 65) pool = pool.concat(LIFE_CLAUSE_VIOLENT);
    if (sys.corruption >= 60) pool = pool.concat(LIFE_CLAUSE_CORRUPT);
    return 'Dominant native life: ' + rng.pick(LIFE_ADJ) + ' ' + rng.pick(LIFE_NOUN) +
      rng.pick(pool);
  }

  /* Buckets tried in order, first match wins — a held system reads as held
   * before anything else about it, the way it would to a visitor too. */
  var CULTURE_BUCKETS = [
    { test: function (sys) { return sys.pirateHeld; }, lines: [
      'Nominally unclaimed. Actually spoken for. Everyone here already knows which is true, and keeps up the paperwork anyway.',
      'A waystation dressed as a town — cargo moves through faster than the people do, and nobody asks where either came from.',
      'The hospitality is real. So is the tab you did not agree to.'
    ] },
    { test: function (sys) { return sys.violence >= 65 && sys.corruption >= 60; }, lines: [
      'Run the way a protection racket runs a neighbourhood — quietly, thoroughly, with excellent record-keeping.',
      'Ask no question you are not prepared to pay to have answered, or to have asked about you.'
    ] },
    { test: function (sys) { return sys.violence >= 65; }, lines: [
      'No one is obviously in charge, which the locals insist is the same as everyone being in charge, right before they ask you to leave.',
      'Doors here have more locks than windows. Read into that what you like.',
      'Visitors are welcome. Staying is a separate negotiation.'
    ] },
    { test: function (sys) { return sys.corruption >= 60; }, lines: [
      'Everything has a price, including the things that are supposed to be free.',
      'Very orderly, provided you already know who to pay.',
      'The paperwork is immaculate. So is the discretion, for a fee.'
    ] },
    { test: function (sys) { return sys.violence < 25 && sys.corruption < 30; }, lines: [
      'Quiet, orderly, and faintly proud of it — the sort of place that prints its own tourist pamphlets.',
      'Everything works, on schedule, without anyone seeming to strain for it.',
      'A pleasant kind of boring. Bring a book.'
    ] },
    { test: function () { return true; }, lines: [
      'Unremarkable, in the way most of the galaxy actually is.',
      'Neither dangerous nor especially safe — ordinary, and mostly left alone.',
      'Gets by. Nobody writes home about it, which is its own kind of review.'
    ] }
  ];

  function cultureNote(sys, rng) {
    var bucket = CULTURE_BUCKETS[CULTURE_BUCKETS.length - 1];
    for (var i = 0; i < CULTURE_BUCKETS.length; i++) {
      if (CULTURE_BUCKETS[i].test(sys)) { bucket = CULTURE_BUCKETS[i]; break; }
    }
    var line = rng.pick(bucket.lines);
    var bias = (sys.government && sys.government.lowTechBias) || 0.5;
    if (bias >= 0.6) line += ' Everything here runs on salvage and stubbornness.';
    else if (bias <= 0.25) line += ' Gleaming, over-engineered, and faintly humourless about it.';
    return line;
  }

  /* `cultureNote` is a rumour about the GOVERNMENT (violence, corruption,
   * who holds the place) — one voice, repeated per habitable world because
   * that is what a traveller would actually have heard about each one.
   * `systemNote` is a different kind of line entirely: a rumour about the
   * SYSTEM ITSELF, and unlike cultureNote it is keyed off what the
   * generator actually put here — how many worlds, what they are, how much
   * infrastructure — rather than the two permissivity axes. Two systems
   * with an identical government can still read completely differently:
   * one a two-world garden cluster, the other six gas giants and a fuel
   * depot. This is why nobody would call either one "just another system"
   * even before knowing a thing about who runs it. One per system, not one
   * per world — it is a fact about the place as a whole. */
  function systemProfile(sys) {
    var bodies = sys.bodies || [];
    var planets = bodies.filter(function (b) { return b.kind === 'planet'; });
    var giants = planets.filter(function (p) {
      return p.type === 'gasGiant' || p.type === 'iceGiant';
    }).length;
    var habitable = planets.filter(function (p) { return p.habitable; }).length;
    var ports = (sys.ports || bodies.filter(isStation)).length;
    return { planets: planets.length, giants: giants, habitable: habitable, ports: ports };
  }

  /* Tried in order, first match wins — same discipline as CULTURE_BUCKETS.
   * A genuinely settled system (2+ habitable worlds) is the rarest and most
   * notable thing that can be true of a system, so it is checked first;
   * "busy" and "sparse" are judged after everything more specific has had
   * its chance, since either can be true of almost any system by accident. */
  var SYSTEM_DESC_BUCKETS = [
    { test: function (p) { return p.habitable >= 2; }, lines: [
      'Two good worlds in one system is rare enough that the people who grew up here rarely bother leaving.',
      'A genuine cluster, not just a waypoint — enough livable ground that nobody has had to fight over the good one yet.',
      'Settlers count themselves lucky here, and say so, often, to anyone passing through.'
    ] },
    { test: function (p) { return p.habitable === 1; }, lines: [
      'One good world holds up an entire system\'s worth of traffic — everything else here exists to service it.',
      'A single green world in an otherwise unremarkable system, and it shows in how much of the sky is aimed at it.',
      'Take away the one habitable rock and there would be no reason for anyone to be out this far at all.'
    ] },
    { test: function (p) { return p.giants >= 2 && p.habitable === 0; }, lines: [
      'Nothing here to breathe, plenty to skim — this system earns its keep off gas, not ground.',
      'A miner\'s system: giants for fuel and reagents, and not one world anybody would choose to stand on.',
      'The traffic here is all cargo. Nobody comes for the view, because there isn\'t one worth having.'
    ] },
    { test: function (p) { return p.planets <= 4; }, lines: [
      'A sparse system, and it shows — barely enough worlds out here to justify the trip.',
      'Thin pickings. Whatever business exists here, there is not much of it.',
      'Most ships pass through without stopping. There is little reason to do otherwise.'
    ] },
    { test: function (p) { return p.ports >= 5; }, lines: [
      'Traffic control here earns its pay — this system moves more ships than it has worlds to put them around.',
      'Busy, cluttered and profitable. Nobody comes here for the scenery.',
      'A genuine junction. Half the ships passing through are only here to reach somewhere else.'
    ] },
    { test: function () { return true; }, lines: [
      'An ordinary system: a handful of worlds, none of them remarkable, doing what most systems do.',
      'Nothing here ever demanded a name people would remember, and nothing about it suggests that will change.',
      'Unremarkable in the way most of the galaxy actually is — which is not the same as empty.'
    ] }
  ];

  function systemNote(sys, rng) {
    var profile = systemProfile(sys);
    var bucket = SYSTEM_DESC_BUCKETS[SYSTEM_DESC_BUCKETS.length - 1];
    for (var i = 0; i < SYSTEM_DESC_BUCKETS.length; i++) {
      if (SYSTEM_DESC_BUCKETS[i].test(profile)) { bucket = SYSTEM_DESC_BUCKETS[i]; break; }
    }
    return rng.pick(bucket.lines);
  }

  function buildFlavor(sys, base) {
    var fr = base.fork('flavor-culture');
    var planets = (sys.bodies || []).filter(function (b) {
      return b.kind === 'planet' && b.habitable;
    });
    for (var i = 0; i < planets.length; i++) {
      var world = planets[i];
      var wr = fr.fork('world-' + world.id);
      world.lifeNote = lifeNote(sys, wr);
      world.cultureNote = cultureNote(sys, wr);
    }
    /* Own leaf fork off `fr`, taken after the per-world loop above but
     * completely unaffected by how many times that loop ran — `fork()` is
     * keyed on (label, seed), never on call order or prior draws — so
     * adding this line disturbs nothing that already existed for any
     * existing seed, including the per-world notes right above it. */
    sys.systemNote = systemNote(sys, fr.fork('system'));
  }

  /* --- ships that are not carrying anything -----------------------------
   * Police interceptors, hired escorts and pirates. They use the same rails
   * philosophy as the freighters — a police patrol is a timetable between
   * two of its faction's ports, an escort shadows a specific freight run,
   * and a pirate sits on a real Kepler orbit loitering above a busy lane.
   * All three are pure functions of t until the player gets close enough to
   * matter, at which point Sim.updateEncounters lifts them off the rail
   * (see sim.js for why that boundary is where it is). */
  /* Scaled against the player, not chosen in isolation. The whole
   * interdiction mechanic rests on a full hold being slower than a pirate
   * and an empty one being faster, so these move whenever the ship's
   * thrust does — and there is a test that fails if they stop straddling
   * it. Interceptors are faster than anything, which is the point of them.
   *
   * THE TEST WAS POINTING AT THE WRONG SHIP. It measured a bare
   * Sim.circularOrbit hull, which carries SHIP_SPEC's thrust — the
   * generator's lift reference, deliberately frozen (see SHIP_SPEC) — and
   * not the Talon the player actually flies. So the hulls could get half
   * as fast again and the guard would sit there passing. It measures a
   * real Talon now, and these five numbers moved by the same 1.5 the
   * hulls did so that the straddle survives it. The capital is the one
   * that did not: it does not chase anything, which is the whole of what
   * makes it frightening.
   *
   * AT THEIR HULLS' OWN LENGTHS (2026-12-23). Astra asked for the ships to
   * be made smaller too, since they don't need to be that big, and, asked
   * whether freight shrinks with them: "Shrink warships only". These were
   * drawn at 1.5 to 6.5 times the hull they fly: a 240 m cutter whose
   * model is fitted at 37 m, a 520 m capital that is 150 m when you walk
   * her decks. Each size is now its hull's fitted length (src/hullfit.js,
   * through Combat.HULLS' mesh key: police dart 33, merc peregrine 34,
   * pirate runner 40, navy cutter 37, capital 150, tender samaritan 29,
   * tug bollard 25; the Syndicate heavy below, enforcerheavy 31). The
   * per-ship jitter draw is still taken, so no seed moves; a ship drawn
   * under her hull's length is drawn at it (Render.hullLength). Freight,
   * liners and the bulk carriers are left as they were: their size is
   * what their hold is, and the economy reads it. test/patrolsize.test.js
   * holds each class to its hull. */
  var PATROL_CLASSES = {
    police: { size: 0.033, color: '#8fd0ff', accel: 0.0315, label: 'interceptor' },
    merc:   { size: 0.034, color: '#d8b0ff', accel: 0.0285, label: 'mercenary' },
    pirate: { size: 0.040, color: '#ff8a76', accel: 0.0255, label: 'pirate' },
    /* A faction's own warship. Slow — it does not chase, it ARRIVES, and
     * anything that wants to run from one can. What makes it frightening is
     * that it is enormous and it does not negotiate, not that it is quick.
     *
     * For now it only patrols: hunting the player on notoriety is a
     * separate piece of work, and a navy that merely EXISTS in the sky of
     * well-governed systems is worth having on its own. */
    navy:   { size: 0.037, color: '#b8c6d8', accel: 0.0090, label: 'naval cutter' },
    /* THE ONE YOU RUN FROM. The cutter above is what gets dispatched after
     * you; this is what does not have to be dispatched, because it is
     * already where it intends to be. Four times the cutter's length and a
     * quarter of its acceleration: a capital does not chase anything, and the
     * reason that is not a weakness is that it does not need to.
     *
     * Astra: "There are ships for the capital class." There are — capital-l
     * has been in the library since the September drop with nothing flying
     * it, which is a hull nobody ever sees. */
    capital: { size: 0.150, color: '#c4d2e4', accel: 0.0022, label: 'capital ship' },
    /* A rescue tender. Unarmed on purpose — its protection is that
     * shooting one is an unusually serious crime, not that it can fight
     * back. Present now so the hull is in the sky before the mechanic
     * that calls one exists; being able to SEE the service is half of
     * knowing you can use it. */
    tender: { size: 0.029, color: '#ffd36b', accel: 0.0188, label: 'rescue tender' },
    /* A port tug. Slower than a tender and it does not need to be quick:
     * it is never going anywhere except the far side of its own berth. */
    tug:    { size: 0.025, color: '#ffc46b', accel: 0.0120, label: 'port tug' }
  };
  var NAVY_NAMES = ['Resolute', 'Intransigent', 'Adamant', 'Sovereign', 'Implacable',
                    'Vigilant', 'Unyielding', 'Redoubt'];
  var TENDER_NAMES = ['Samaritan', 'Good Turn', 'Lifeline', 'Standby', 'Helping Hand',
                      'Second Wind', 'Fair Wind', 'Salvor'];
  /* Tugs are named the way harbour tugs are: short, blunt, and no romance
   * whatsoever about the job. */
  var TUG_NAMES = ['Bollard', 'Capstan', 'Hawser', 'Chock', 'Stanchion',
                   'Fender', 'Cleat', 'Warp'];

  /* A capital's own size letter, seeded per ship. Everywhere else in this
   * game a size letter is a fact about a CLASS — `hullSize()` reads it off
   * `HULL_ASSIGN`, so every capital is the same hull. This is the first
   * place a size belongs to a particular vessel, because it has to: the
   * tender a capital launches is sized to the ship that launched it, and
   * "all capitals are L" would make that rule say nothing.
   *
   * HASHED OFF THE SHIP'S ID, NOT DRAWN FROM THE PATROL STREAM. The first
   * version called `rng.next()` and the economy suite caught it within the
   * minute: one extra draw shifted every subsequent draw in `buildPatrols`,
   * which changed WHICH SYSTEMS GET CAPITALS AT ALL — capitals went from
   * rarer than cutters to more common than them, and every seed in the
   * galaxy quietly became a different place. Exactly the failure doctrine 2
   * exists to prevent. Hashing an id that is already deterministic costs
   * nothing and consumes nothing. */
  function capitalSizeLetter(id, seed) {
    var h = global.RNG ? global.RNG.hashString('capsize|' + seed + '|' + id) : 0;
    var r = (h % 1000) / 1000;
    return r < 0.3 ? 's' : r < 0.75 ? 'm' : 'l';
  }
  var POLICE_NAMES = ['Vigil', 'Sentinel', 'Warden', 'Picket', 'Marshal', 'Bastion',
                      'Cordon', 'Lictor'];
  var MERC_NAMES = ['Hired', 'Contract', 'Retainer', 'Bondsman', 'Freelance'];

  /* ---- THE SYNDICATE'S OWN MUSCLE (2026-09-24) ----------------------------
   * Astra: "give the syndicate all ships with the addition of enforcer-*
   * and enforcer_heavy-*. Syndicate is mafia. Pirates are like their
   * disposable muscle."
   *
   * So the ladder, top to bottom, is: the FLAGSHIP (a capital, the one you
   * cannot buy your way past), the HEAVY (enforcer_heavy — a standing
   * presence in a hold, the mob's answer to a garrison cutter), the
   * ENFORCER (enforcer — its beat cops, the enforcement wing that already
   * carried SYNDICATE_GUN), and at the bottom the PIRATES, who were always
   * flying the outlaw flag and are now understood as what they are: cheap,
   * deniable, and expendable. Everything else a power flies — traders,
   * tugs, tenders — the Syndicate already had, because a ship out of a
   * Syndicate port flies the Syndicate's flag.
   *
   * Enforcers are named like the job, not like the law. */
  var ENFORCER_NAMES = ['Collector', 'Fixer', 'Button', 'Associate', 'Earner',
                        'Envoy', 'Arbiter', 'Courtesy'];
  var HEAVY_NAMES = ['Consigliere', 'Underboss', 'Capo', 'Padrone', 'Principal',
                     'Silent Partner', 'Last Word', 'Standing Offer'];

  /* A size letter for one ship, hashed off its id — the same trick as
   * capitalSizeLetter and for the same reason: a draw from the patrol
   * stream would move every patrol after it. The enforcer families come in
   * S, M and L and Astra asked for all of them, so the letter is per ship
   * rather than per class; a hold's beat cops are a mix, the way a real
   * crew is. `salt` keeps an enforcer and a heavy with the same id from
   * being forced to agree. */
  function hashedSizeLetter(salt, id, seed) {
    var h = global.RNG ? global.RNG.hashString(salt + '|' + seed + '|' + id) : 0;
    var r = (h % 1000) / 1000;
    return r < 0.34 ? 's' : r < 0.72 ? 'm' : 'l';
  }
  /* The Syndicate paints its hulls the way it paints its docks. */
  var SYNDICATE_HULL = '#c4322a';

  /* Raiders name their ships like a threat or a joke. Thirty, not ten
   * (2026-11-22): with ten, two "The Scrag"s in one system was ordinary,
   * and the names are how a dock talks about a raider. */
  var PIRATE_NAMES = ['Blackwake', 'Cutter', 'Grudge', 'Salt', 'Bonepick', 'Harrow',
                      'Vulture', 'Scrag', 'Tallow', 'Wraith', 'Gutter Saint', 'Rust Widow',
                      'Short Fuse', 'Bad Penny', 'Gallows', 'Magpie', 'Jackal', 'Lamprey',
                      'Spite', 'Mercy Not', 'Hangnail', 'Carrion', 'Long Odds', 'Splinter',
                      'Hollow Promise', 'Kestrel', 'Black Dog', 'Rook', 'Sorrow', 'Ninefold'];
  /* The Syndicate names its flagships like a boardroom, not a gang
   * (Astra, 2026-11-22: "Syndicate ships should have a different name
   * list"). A flagship used to draw from the raiders' list. */
  var SYNDICATE_FLAGSHIP_NAMES = ['Chairman', 'Patron', 'Benefactor', 'Proprietor', 'Trustee',
                                  'Old Man', 'Godmother', 'Landlord', 'Board of Directors',
                                  'Majority Holder', 'Family Business', 'Gentleman\'s Agreement'];
  /* One name per hull in a system. Takes the drawn index and walks on to
   * the next free one, so it costs exactly the one draw pick() did and no
   * stream moves. */
  function freshName(rng, list, used) {
    var at = rng.int(0, list.length - 1);
    for (var k = 0; k < list.length; k++) {
      var nm = list[(at + k) % list.length];
      if (!used[nm]) { used[nm] = true; return nm; }
    }
    return list[at];
  }
  /* "Vigil 12", "Bollard 6": the drawn number, walked on past any hull in
   * the system already flying that name. No extra draw. */
  function numberedName(sys, stem, num) {
    var taken = {};
    (sys.patrols || []).forEach(function (p) { if (p.name) taken[p.name] = true; });
    for (var k = 0; k < 200; k++) { var nm = stem + ' ' + (num + k); if (!taken[nm]) return nm; }
    return stem + ' ' + num;
  }
  /* How many raiders a system draws, by its corruption (Astra, 2026-11-22:
   * "Pirate or syndicate presence should go up with the corruption level
   * in a system, yes, but they shouldn't be a majority of most civilized
   * places"). Clean (below 25): none or one. Bribeable: one or two. Bought
   * (60+): one to four. Never more than half the ports, as before. */
  function pirateRange(corruption, nPorts) {
    var c = corruption === undefined ? 40 : corruption;
    var lo = c < 25 ? 0 : 1;
    var hi = c < 25 ? 1 : c < 45 ? 2 : c < 60 ? 3 : 4;
    return { lo: lo, hi: Math.max(lo, Math.min(hi, Math.max(1, Math.round(nPorts / 2)))) };
  }

  /* A route object shaped exactly like a trade route, so Sim.trafficState
   * can fly it without knowing or caring that nobody aboard is trading. */
  function patrolRoute(id, name, spec, A, B, sys, rng, t0) {
    var parent = commonParent(A, B, sys);
    var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
    var local = A.parentBody === B.parentBody;
    var dist = local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
                     : Math.sqrt(ra * ra + rb * rb);
    var cruise = Math.max(600, Math.min(2 * Math.sqrt(dist / spec.accel), 90 * 86400));
    var layover = rng.range(0.05, 0.4) * 86400;   // patrols do not sit around
    var period = 2 * (cruise + layover);
    return {
      id: id, name: name, cls: spec.cls, className: spec.label,
      size: spec.size * rng.range(0.85, 1.2), color: spec.color,
      from: A.id, to: B.id, parentId: parent.id, local: local,
      cruise: cruise, layover: layover, period: period,
      t0: t0 === undefined ? rng.range(0, period) : t0,
      out: [], back: [], distance: dist
    };
  }

  /* The development a system needs before a power garrisons it (the
   * cutter) or parks a capital over it. Both are RANKS dressed as numbers
   * — "the better-run part of the galaxy" — so when the development
   * distribution moves, they have to move with it or they stop meaning
   * what they say. Measured across every claimed system in kawartha (212)
   * and in beaverton + driftwood (424), legacy orbits against the warm
   * chain (kawartha / the other two):
   *                 eligible, legacy   warm chain, old gate   new gate
   *   cutter        28.8% / 27.6%      45.8% / 46.9% (0.55)   27.8% / 26.9% (0.63)
   *   capital       13.7% / 13.2%      30.7% / 29.5% (0.60)   13.2% / 10.8% (0.68) */
  var NAVY_MIN_DEV = 0.63;
  var CAPITAL_MIN_DEV = 0.68;
  /* And the Syndicate flagship's permissivity floor, moved for the same
   * reason the other way (see its gate). Was 58. */
  var FLAGSHIP_MIN_CRIME = 56;

  function buildPatrols(sys, base) {
    var rng = base.fork('patrols');
    sys.patrols = [];
    var ports = sys.ports || [];
    if (ports.length < 2) return;
    var id = 0;

    /* Police: each faction patrols between a pair of its OWN ports. A
     * faction holding a single port instead runs a boundary patrol out to
     * the nearest neighbouring port, which is a more interesting line to
     * fly anyway. */
    (sys.factions || []).forEach(function (fac) {
      /* A pirate band runs no police and searches nobody (2026-10-31): its
       * own raiders are the only patrol, below. */
      if (fac.pirate) return;
      var mine = ports.filter(function (p) { return p.faction === fac.id; });
      if (!mine.length) return;
      // A permissive system is thinly policed, which is HOW it stays
      // permissive — crimeScore is set by buildGovernment, which always
      // runs before this. Legacy/standalone calls with no government pass
      // (crimeScore undefined) get the untouched original count.
      var crimeFactor = sys.crimeScore === undefined ? 1 : 1 - (sys.crimeScore / 100) * 0.5;
      var count = Math.max(1, Math.round(Math.min(3, Math.round(mine.length / 1.5)) * crimeFactor));
      for (var k = 0; k < count; k++) {
        var A = mine[k % mine.length];
        var B;
        if (mine.length > 1) B = mine[(k + 1) % mine.length];
        else {
          var others = ports.filter(function (p) { return p !== A; });
          B = others[rng.int(0, others.length - 1)];
        }
        if (!B || B === A) continue;
        var spec = { cls: 'police', accel: PATROL_CLASSES.police.accel,
                     size: PATROL_CLASSES.police.size, color: fac.color,
                     label: PATROL_CLASSES.police.label };
        /* THE MOB'S OWN COPS fly the mob's own hull. Everything that makes
         * this a police patrol — kind, route, speed, the draws below — is
         * untouched; `hullClass` and a hashed size letter are the whole
         * difference, and neither takes a draw. The name comes off a
         * different list with the SAME single `pick`, so the stream after
         * it is byte-identical to a build without this. */
        var mob = !!fac.outlaw;
        var pid = 'n' + (id++);
        var cop = {
          id: pid, kind: 'police', faction: fac.id,
          name: numberedName(sys, rng.pick(mob ? ENFORCER_NAMES : POLICE_NAMES), rng.int(1, 40)),
          className: mob ? 'enforcer' : 'interceptor', color: fac.color,
          size: PATROL_CLASSES.police.size, accel: PATROL_CLASSES.police.accel,
          rail: { type: 'route', route: patrolRoute(pid, '', spec, A, B, sys, rng) }
        };
        if (mob) {
          cop.hullClass = 'enforcer';
          cop.sizeLetter = hashedSizeLetter('enforcer', pid, (sys && sys.seed) || '');
        }
        sys.patrols.push(cop);
      }
    });

    /* The navy. Rare on purpose: a warship in every system is wallpaper,
     * and the point of one is that seeing it means something. A faction
     * fields one only where it has the industry to build it and the
     * order to justify it — high development, low crime — and never more
     * than one per faction per system.
     *
     * Note this reads sys.development, which buildGovernment sets from the
     * mean of the ports' own `dev`. Both it and crimeScore are already
     * computed by the time buildPatrols runs. */
    (sys.factions || []).forEach(function (fac) {
      /* The syndicate does not field a navy. It fields pirates, which are
       * generated below and are a different thing with a different rail. */
      if (fac.outlaw) return;
      /* NO FOOTHOLD IN A HOLD. A patrol rail is a STANDING presence: a
       * warship that lives here, on a timetable, between two ports of its
       * own. That is precisely what a syndicate will not tolerate and what
       * the waste ban exists to deny — the ban is the excuse, the absence
       * of a garrison is the point.
       *
       * Passing through is a different matter, and is handled just below.
       * Denying a fleet a base is not the same as denying it a course. */
      if (sys.pirateHeld) return;
      var mine = ports.filter(function (p) { return p.faction === fac.id; });
      if (mine.length < 2) return;
      /* Thresholds measured, not guessed: across ten seeds sys.development
       * ran 0.28–0.61 and crimeScore 12–90. An earlier 0.62 gate excluded
       * every system that exists. 0.55 and 55 put a navy in roughly the
       * top third of well-run systems, which is what "rare but real" wants
       * to mean here. */
      /* RE-MEASURED 2026-11-03 (stars stage 2), and moved UP, which is the
       * same doctrine run the other way. The warm chain settled more of
       * every system — mean development 0.56 → 0.64 across kawartha — and
       * at 0.55 the gate let in 46% of every claimed system (was 29%) and
       * 79% of the well-run ones (was 53%): a garrison stopped being a sign
       * of anything. 0.63 lets in the share 0.55 used to — 27.8% in
       * kawartha (59 of 212 claimed systems, against 61), 26.9% across
       * beaverton and driftwood (114 of 424, against 117) — and systems
       * with a cutter go 21.2% → 19.8% and 19.8% → 18.6%. The irony that
       * 0.62 was once the number that excluded everything is noted; the
       * distribution moved under it. */
      var dev = sys.development === undefined ? 0.5 : sys.development;
      var crime = sys.crimeScore === undefined ? 40 : sys.crimeScore;
      if (dev < NAVY_MIN_DEV || crime > 55) return;
      /* Even then, not every time. A seeded coin so two systems with the
       * same numbers do not both get one. */
      if (!rng.chance(0.45)) return;
      var NA = mine[rng.int(0, mine.length - 1)];
      var NB = mine.filter(function (p) { return p !== NA; })[0];
      if (!NB) return;
      var nspec = { cls: 'navy', accel: PATROL_CLASSES.navy.accel,
                    size: PATROL_CLASSES.navy.size, color: PATROL_CLASSES.navy.color,
                    label: PATROL_CLASSES.navy.label };
      sys.patrols.push({
        id: 'n' + (id++), kind: 'navy', faction: fac.id,
        name: 'FNS ' + rng.pick(NAVY_NAMES),
        className: PATROL_CLASSES.navy.label, color: fac.color,
        size: PATROL_CLASSES.navy.size, accel: PATROL_CLASSES.navy.accel,
        rail: { type: 'route', route: patrolRoute('n' + (id - 1), '', nspec, NA, NB, sys, rng) }
      });
    });

    /* A CAPITAL, where a faction has something worth parking one over.
     * Strictly rarer than the cutter and deliberately gated on the same
     * numbers being BETTER rather than on a separate rule: a capital is the
     * navy saying this system matters, so it wants the systems a garrison
     * already qualifies for, at the top of that range, and then a coin on
     * top. Across sixty seeds that puts one in a handful of systems and
     * none at all in most. */
    (sys.factions || []).forEach(function (fac) {
      if (fac.outlaw || sys.pirateHeld) return;
      var mineC = ports.filter(function (p) { return p.faction === fac.id; });
      if (mineC.length < 2) return;
      var devC = sys.development === undefined ? 0.5 : sys.development;
      var crimeC = sys.crimeScore === undefined ? 40 : sys.crimeScore;
      /* MEASURED, not guessed, the same way the cutter's gate was. At
       * 0.68/35 a sixty-system sweep produced exactly zero capitals, which
       * is not "rare", it is "absent" — the same failure the cutter's first
       * 0.62 threshold had. 0.60/45 puts one over a handful of the
       * best-run systems and none at all in most. */
      /* RE-MEASURED 2026-11-03 (stars stage 2), for the reason the cutter's
       * was: with development up 0.56 → 0.64, 0.60 let in 30.7% of held
       * kawartha systems (was 13.7%) and 26 systems had a capital where 12
       * had. 0.68 lets in 13.2% (28 of 212) and puts a capital over 11;
       * across beaverton and driftwood 10.8% eligible (46 of 424, was 56)
       * and 21 capitals (was 22). */
      if (devC < CAPITAL_MIN_DEV || crimeC > 45) return;
      if (!rng.chance(0.35)) return;
      var CA = mineC[rng.int(0, mineC.length - 1)];
      var CB = mineC.filter(function (p) { return p !== CA; })[0];
      if (!CB) return;
      var cspec = { cls: 'capital', accel: PATROL_CLASSES.capital.accel,
                    size: PATROL_CLASSES.capital.size,
                    color: PATROL_CLASSES.capital.color,
                    label: PATROL_CLASSES.capital.label };
      var capId = 'n' + (id++);
      var capLetter = capitalSizeLetter(capId, (sys && sys.seed) || '');
      sys.patrols.push({
        id: capId, kind: 'capital', faction: fac.id,
        name: 'FNS ' + rng.pick(NAVY_NAMES),
        className: PATROL_CLASSES.capital.label, color: fac.color,
        /* Drawn scale follows the letter, so a ship that launches a big
         * tender looks like one. */
        size: PATROL_CLASSES.capital.size * (capLetter === 'l' ? 1.3
                                           : capLetter === 's' ? 0.75 : 1),
        accel: PATROL_CLASSES.capital.accel,
        sizeLetter: capLetter,
        rail: { type: 'route', route: patrolRoute('n' + (id - 1), '', cspec, CA, CB, sys, rng) }
      });
    });

    /* ---- AND THE OTHER SIDE HAS ONE TOO ----------------------------------
     * Astra: "anything you do for the military power in the region, also do
     * for Syndicate, since they're basically the alternative."
     *
     * She is right that it is the same object, and the interesting part is
     * that it is the same object with the LAW REVERSED. A naval capital
     * makes the volume around it a place where a crime cannot be bought
     * off at any price; a Syndicate flagship makes the volume around it a
     * place where anything can. Two hulls, one mechanic, opposite signs —
     * which is a better description of what the two powers are than any
     * amount of prose about them.
     *
     * Gated on the mirror of the navy's numbers rather than on a new rule,
     * for the same reason the navy's were gated on a garrison being BETTER:
     * a flagship goes where its power is strongest. For the Syndicate that
     * is somewhere lawless and worth having — high crime, and enough of an
     * economy to be worth standing over. Pirate-held systems always qualify
     * because that is what a pirate hold IS.
     *
     * Its own fork so no existing seed's naval patrols move. */
    (function () {
      var sr = rng.fork ? rng.fork('syndicate') : rng;
      var devS = sys.development === undefined ? 0.5 : sys.development;
      var crimeS = sys.crimeScore === undefined ? 40 : sys.crimeScore;
      /* RE-MEASURED 2026-11-03 (stars stage 2), the mirror of the capital's
       * move. Richer systems are less violent (median permissivity 48 → 44
       * across kawartha), so at 58 the gate let in 55 of 300 seed-i systems
       * where it let in 64, and with the navy's capitals restored the
       * flagships fell to 0.42-0.53 of them (master: 0.61) - "half the
       * power", the reading 0.65 below was chosen to avoid. 56 lets in 62
       * of 300 (was 64), 87 of 212 claimed kawartha systems (was 89) and
       * 96 of 212 in beaverton (was 94). */
      if (sys.heldBy !== 'syndicate' && (crimeS < FLAGSHIP_MIN_CRIME || devS < 0.28)) return;
      /* MEASURED like the navy's was. Eleven systems in sixty clear the
       * gate; at 0.40 that produced four flagships against the navy's
       * eight, which reads as the Syndicate being half the power rather
       * than as it operating in half the places. 0.65 puts seven in the
       * sky — close enough to parity that meeting one is not a curiosity,
       * and still the rarer of the two hulls, because the places it can
       * stand ARE rarer. */
      if (!sr.chance(0.65)) return;
      var anyPorts = ports.slice();
      if (anyPorts.length < 2) return;
      var SA = anyPorts[sr.int(0, anyPorts.length - 1)];
      var SB = anyPorts.filter(function (p) { return p !== SA; })[0];
      if (!SB) return;
      var sspec = { cls: 'capital', accel: PATROL_CLASSES.capital.accel,
                    size: PATROL_CLASSES.capital.size,
                    color: SYNDICATE_HULL, label: 'flagship' };
      /* The Syndicate's flagship carries a tender too, and it will come
       * for you. That is not generosity — a salvage crew that reaches a
       * stranded hull first is in an extremely good negotiating position,
       * and the only thing the two services have in common is that
       * somebody arrives. */
      var synId = 's' + (id++);
      var synLetter = capitalSizeLetter(synId, (sys && sys.seed) || '');
      sys.patrols.push({
        id: synId, kind: 'capital', faction: 'outlaw', outlaw: true,
        name: 'The ' + sr.pick(SYNDICATE_FLAGSHIP_NAMES),
        className: 'flagship', color: SYNDICATE_HULL,
        size: PATROL_CLASSES.capital.size * 0.92 *
              (synLetter === 'l' ? 1.3 : synLetter === 's' ? 0.75 : 1),
        accel: PATROL_CLASSES.capital.accel,
        sizeLetter: synLetter,
        rail: { type: 'route', route: patrolRoute('s' + (id - 1), '', sspec, SA, SB, sys, sr) }
      });
    })();

    /* A cutter PASSING THROUGH a hold.
     *
     * The ban would deny the navy a foothold, but in practice it is hard
     * to keep them from passing through. So: no garrison above,
     * and here a cutter on a transit leg between two of the system's ports
     * regardless of whose flag they fly — it is not based here, it is
     * crossing. Marked `passing` so the HUD can say so and so nothing
     * downstream mistakes it for the garrison a hold does not have.
     *
     * Uncommon, because the interesting fact about pirate space is that
     * the navy is usually NOT there. It flies the nearest major's colours:
     * a fleet crossing somebody else's territory is still somebody's. */
    if (sys.pirateHeld && ports.length >= 2 && rng.chance(sys.heldBy === 'pirate' ? 0.55 : 0.18)) {
      var majors = (sys.factions || []).filter(function (f) { return !f.outlaw; });
      if (majors.length) {
        var pf = majors[rng.int(0, majors.length - 1)];
        var PA = ports[rng.int(0, ports.length - 1)];
        var PB = ports.filter(function (p) { return p !== PA; })[0];
        if (PB) {
          var pspec = { cls: 'navy', accel: PATROL_CLASSES.navy.accel,
                        size: PATROL_CLASSES.navy.size, color: PATROL_CLASSES.navy.color,
                        label: PATROL_CLASSES.navy.label };
          sys.patrols.push({
            id: 'n' + (id++), kind: 'navy', faction: pf.id, passing: true,
            name: 'FNS ' + rng.pick(NAVY_NAMES),
            className: PATROL_CLASSES.navy.label + ' (in transit)', color: pf.color,
            size: PATROL_CLASSES.navy.size, accel: PATROL_CLASSES.navy.accel,
            rail: { type: 'route', route: patrolRoute('n' + (id - 1), '', pspec, PA, PB, sys, rng) }
          });
        }
      }
    }

    /* ---- the two rescue services, and why they are two --------------------
     * Astra: "The Tug is only ever found around space ports and shipyards,
     * but the rescue tender, that's launched from the local Capital class
     * ship." Two craft doing one job from two different places, and the
     * difference between them is the whole geography of being rescued:
     *
     *   A PORT TUG belongs to a berth. It works the volume around a
     *   spaceport or a shipyard and it does not leave — so near a port you
     *   can always be recovered, and that is one more thing a port is FOR.
     *
     *   A CAPITAL'S TENDER belongs to a warship, and the warship is in a
     *   handful of systems. Where a capital flies, help reaches the deep;
     *   where none does, running dry away from a port is on you.
     *
     * The consequence is the reason to do it this way. A capital already
     * made the volume around it WORSE — it sees four times as far and its
     * witness cannot be bought. Now it also makes that volume survivable.
     * The same hull carries both signs, which is a better thing for a
     * warship to be than a threat with no upside.
     *
     * Note there is no `dev` gate on either any more. Whether anyone comes
     * for you is now a question about what is actually in the sky, which
     * is a fact the player can see and fly toward, rather than a number
     * about the system they cannot. */

    /* Port tugs: one per spaceport or shipyard, on a short hop between its
     * own berth and the nearest other port. They are never far from home
     * because home is the point. */
    (function () {
      /* MEASURED. The first cut included `orbital`, which is the commonest
       * role in the game, and produced 218 tugs across forty systems —
       * five and a half per system, every one of them a patrol that has to
       * be woken and steered near the player. That is not a service, it is
       * clutter with a frame cost.
       *
       * A tug belongs where ships are actually worked on: a shipyard, a
       * highport, a fleet carrier. An ordinary orbital port is a place
       * ships stop, not a place they are repaired. */
      var PORT_TUG_ROLES = { highport: 1, shipyard: 1, carrier: 1 };
      /* DOCTRINE 2, and this block is exactly why the doctrine exists. The
       * tug's name, its number and its route were first drawn from the
       * shared patrol `rng` — a variable number of draws, once per
       * qualifying port, BEFORE the tender loop below. Every capital,
       * cutter and trader downstream of it moved. Its own substream costs
       * one allocation and makes the tugs invisible to everything else. */
      var trng = rng.fork('port-tugs');
      /* ONE HIGHPORT TUG A WORLD (2026-11-03, stars stage 2). Highports
       * stand over settled worlds, and the warm chain settled more of them:
       * 48 highports in 25 claimed kawartha systems became 86, and tugs went
       * from 3.12 a system to 5.08 — the 5.45 the first cut was cut back
       * from. A world's highports share one tug now (shipyards and carriers
       * still each keep their own): 3.32 a system in kawartha's first 40
       * stars, 3.17 over rescue-0..23 (was 2.96), 3.61 over the next 120.
       * What did not come back is "not everywhere": every system anybody
       * holds now has a working port, so every one has a tug; the deep, not
       * the system, is where you are on your own. */
      var tugWorlds = {};
      for (var pt = 0; pt < ports.length; pt++) {
        var host = ports[pt];
        var role = host.market && host.market.role;
        if (!PORT_TUG_ROLES[role]) continue;
        if (role === 'highport') {
          var tw = (host.parentBody && host.parentBody.id) || host.id;
          if (tugWorlds[tw]) continue;
          tugWorlds[tw] = true;
        }
        var near = null, nearD = Infinity;
        for (var q = 0; q < ports.length; q++) {
          if (ports[q] === host) continue;
          var dq = Math.abs(radiusAbout(ports[q], sys.root, sys) -
                            radiusAbout(host, sys.root, sys));
          if (dq < nearD) { nearD = dq; near = ports[q]; }
        }
        if (!near) continue;
        var gspec = { cls: 'tug', accel: PATROL_CLASSES.tug.accel,
                      size: PATROL_CLASSES.tug.size,
                      color: PATROL_CLASSES.tug.color,
                      label: PATROL_CLASSES.tug.label };
        sys.patrols.push({
          id: 'n' + (id++), kind: 'tug', faction: host.faction || null,
          name: numberedName(sys, trng.pick(TUG_NAMES), trng.int(1, 12)),
          className: PATROL_CLASSES.tug.label,
          color: PATROL_CLASSES.tug.color,
          size: PATROL_CLASSES.tug.size, accel: PATROL_CLASSES.tug.accel,
          homePort: host.id,
          rail: { type: 'route', route: patrolRoute('n' + (id - 1), '', gspec, host, near, sys, trng) }
        });
      }
    })();

    /* A tender for every capital already in the sky, flying beside its
     * parent. `carriesTender` was stamped on the capital as it was built;
     * this runs after every capital exists, faction and Syndicate alike,
     * so neither had to know about the other.
     *
     * SIZE IS INHERITED. A capital's own seeded size letter picks the
     * tender's hull, which is the whole of Astra's rule — a big warship
     * launches a big tender — and it is the first place in this game where
     * one ship's size is a fact about another. */
    (function () {
      var caps = sys.patrols.filter(function (p) { return p.kind === 'capital'; });
      /* Own substream, for the same reason the tugs have one: the number of
       * draws here is the number of capitals, which varies by system. */
      var drng = rng.fork('capital-tenders');
      for (var ci = 0; ci < caps.length; ci++) {
        var cap = caps[ci];
        var dspec = { cls: 'tender', accel: PATROL_CLASSES.tender.accel,
                      size: PATROL_CLASSES.tender.size,
                      color: PATROL_CLASSES.tender.color,
                      label: PATROL_CLASSES.tender.label };
        /* It rides its parent's own route: a tender is not stationed
         * anywhere, it is stationed ON something, and copying the rail is
         * how two ships keep company without an AI that flies formation. */
        var route = patrolRoute('n' + id, '', dspec,
                                sys.byId[cap.rail.route.from],
                                sys.byId[cap.rail.route.to], sys, drng,
                                cap.rail.route.t0);
        route.cruise = cap.rail.route.cruise;
        route.layover = cap.rail.route.layover;
        route.period = cap.rail.route.period;
        sys.patrols.push({
          id: 'n' + (id++), kind: 'tender',
          faction: cap.faction, outlaw: !!cap.outlaw,
          name: drng.pick(TENDER_NAMES),
          className: PATROL_CLASSES.tender.label,
          color: PATROL_CLASSES.tender.color,
          size: PATROL_CLASSES.tender.size * (cap.sizeLetter === 'l' ? 1.25
                                            : cap.sizeLetter === 's' ? 0.8 : 1),
          accel: PATROL_CLASSES.tender.accel,
          sizeLetter: cap.sizeLetter || 'm',
          parentShip: cap.id,
          rail: { type: 'route', route: route }
        });
      }
    })();

    /* Escorts shadow a real freight run — same endpoints, same schedule,
     * a minute behind. Flying in loose formation with a freighter is the
     * cheapest way to make a hired gun legible without any AI at all. */
    var valuable = (sys.traffic || []).filter(function (r) {
      return !r.local && r.cls !== 'shuttle';
    });
    var nMerc = Math.min(valuable.length, rng.int(0, 2));
    for (var m = 0; m < nMerc; m++) {
      var host = valuable[rng.int(0, valuable.length - 1)];
      var A2 = sys.byId[host.from], B2 = sys.byId[host.to];
      var mspec = { cls: 'merc', accel: PATROL_CLASSES.merc.accel,
                    size: PATROL_CLASSES.merc.size, color: PATROL_CLASSES.merc.color,
                    label: PATROL_CLASSES.merc.label };
      var route = patrolRoute('n' + id, '', mspec, A2, B2, sys, rng, host.t0 - 90);
      // Match the freighter's own schedule so they actually stay together.
      route.cruise = host.cruise;
      route.layover = host.layover;
      route.period = host.period;
      sys.patrols.push({
        id: 'n' + (id++), kind: 'merc',
        faction: sys.byId[host.from].faction,
        name: rng.pick(MERC_NAMES) + ' ' + rng.pick(HULL_NAMES),
        className: 'mercenary escort', color: PATROL_CLASSES.merc.color,
        size: PATROL_CLASSES.merc.size, accel: PATROL_CLASSES.merc.accel,
        escorting: host.id,
        rail: { type: 'route', route: route }
      });
    }

    /* Pirates do not run a timetable — nobody is expecting them. They sit
     * on a genuine eccentric orbit above a world that has something worth
     * taking, which puts them near the traffic lanes without ever docking.
     * It is still a rail, so they cost nothing until you are close. */
    /* Pirates loiter in ORBIT above somewhere worth robbing. A surface port
     * is no use to them as an anchor — you cannot hold a parking orbit on
     * the ground — so pads are filtered out before the pick. */
    var lanes = ports.filter(function (p) { return !p.surface; }).sort(function (a, b) {
      return (b.market ? b.market.dev : 0) - (a.market ? a.market.dev : 0);
    });
    if (!lanes.length) return;
    var pr = pirateRange(sys.corruption, ports.length);
    var nPirates = rng.int(pr.lo, pr.hi);
    /* NEVER THE MAJORITY in lawful space: raiders plus any Syndicate
     * flagship already in the sky may not outnumber the lawful guns -
     * police and navy, garrison or passing. A system with no law at all
     * still gets at most one, so a lawless backwater is not a pirate
     * port by accident. Holds are exempt: there, the outlaws ARE the law. */
    if (!sys.pirateHeld) {
      var lawful = sys.patrols.filter(function (p) {
        return !p.outlaw && p.faction !== 'outlaw' && (p.kind === 'police' || p.kind === 'navy' || p.kind === 'capital');
      }).length;
      var outlawsUp = sys.patrols.filter(function (p) { return p.outlaw || p.faction === 'outlaw'; }).length;
      nPirates = Math.min(nPirates, Math.max(lawful - outlawsUp, lawful ? 0 : 1));
    }
    /* In a band's own space, the band is out in force (2026-10-31). */
    if (sys.heldBy === 'pirate') nPirates += 2;
    /* Which crew. In a band's own space, the band. Elsewhere raiders are
     * freelancers, and the ones working the same port run together as one
     * crew - shipai.js orgOf reads `band` for who covers whom. */
    var bandId = sys.heldBy === 'pirate' ? (sys.heldById || 'band') : null;
    var usedNames = {};
    sys.patrols.forEach(function (p) { if (p.name) usedNames[p.name.replace(/^The /, '')] = true; });
    for (var q = 0; q < nPirates; q++) {
      var near = lanes[Math.min(lanes.length - 1, rng.int(0, 2))];
      var world = near.parentBody;
      /* Hill sphere against the world's OWN parent, not always the star.
       * A port above a moon is a perfectly good thing to lurk near, and
       * measuring a moon's Hill sphere against the star it does not orbit
       * gives a loitering orbit somewhere out past the planet. */
      var wParent = world.parentBody || sys.root;
      var hill = hillRadius(world.mass, wParent.mass, world.orbit.a, world.orbit.e);
      var lo = Math.max(near.orbit.a * 1.4, world.radius * 3);
      var hi = Math.min(hill * 0.42, Math.max(lo * 1.6, world.radius * 40));
      if (hi <= lo * 1.1) { lo = world.radius * 2.2; hi = world.radius * 8; }
      sys.patrols.push({
        id: 'n' + (id++), kind: 'pirate', faction: 'outlaw',
        name: 'The ' + freshName(rng, PIRATE_NAMES, usedNames),
        className: 'pirate', color: PATROL_CLASSES.pirate.color,
        size: PATROL_CLASSES.pirate.size, accel: PATROL_CLASSES.pirate.accel,
        lurkAt: near.id,
        band: bandId || ('free:' + near.id),
        rail: {
          type: 'orbit', parent: world.id,
          el: {
            a: rng.range(lo, hi), e: rng.range(0.22, 0.55),
            inc: rng.range(0, 28) * DEG,
            lan: rng.angle(), argp: rng.angle(), m0: rng.angle()
          }
        }
      });
    }
  }

  /* ---- THE HEAVY -----------------------------------------------------------
   * The Syndicate's answer to a garrison cutter: a standing presence on a
   * beat between two of the mob's own ports, in the systems it holds. The
   * navy loop in buildPatrols skips outlaws on purpose ("the syndicate does
   * not field a navy") and that stays true — this is not a navy, and it is
   * deliberately NOT kind 'navy'. Several places read `kind === 'navy' &&
   * !passing` as "a naval garrison is based here": the milfuel licence, the
   * fleet carrier, the port's navy livery, verify.cjs's zero-garrisons-in-
   * holds check. A heavy that tripped all of them would put a navy carrier
   * in a Syndicate hold.
   *
   * So it is a POLICE-kind patrol — the top of the enforcement wing — and
   * inherits everything that already makes the mob's cops what they are:
   * SYNDICATE_GUN, answering distress, spoiling a robbery by being in the
   * lane, scanning a hold for the waste the Syndicate bans. What it adds is
   * size and weight: slower than a beat cop and twice the length, because
   * a heavy does not chase you, it is simply where you were going.
   *
   * A SEPARATE PASS, run after buildPatrols, with its own substream and its
   * own id prefix ('e'). Nothing already in the sky moves: not a draw, not
   * a patrol id — and patrol ids matter, because capital and tender sizes
   * are hashed off them. */
  var HEAVY_SPEC = { size: 0.031, accel: 0.0200, label: 'heavy enforcer' };
  /* MEASURED across six galaxies (216 holds), not guessed. Every hold has
   * at least two Syndicate ports and the median has nine — holds are big,
   * busy places — so a port-count gate alone would put a heavy in all of
   * them, which is wallpaper. A 0.6 coin puts one in 58% of holds; a
   * second only where the mob runs ten ports or more. That leaves the
   * beat cops (about two per hold) clearly the commoner sight. */
  var HEAVY_CHANCE = 0.6;
  var HEAVY_TWO_AT = 10;            // own ports before a hold rates a second

  function buildSyndicateHeavies(sys, base) {
    if (sys.heldBy !== 'syndicate') return;
    var fac = (sys.factionById && sys.factionById.outlaw) || sys.outlaw;
    if (!fac) return;
    var mine = (sys.ports || []).filter(function (p) { return p.faction === 'outlaw'; });
    if (mine.length < 2) return;
    var hr = base.fork('syndicate-heavies');
    if (!hr.chance(HEAVY_CHANCE)) return;
    var n = mine.length >= HEAVY_TWO_AT ? 2 : 1;
    var spec = { cls: 'police', accel: HEAVY_SPEC.accel, size: HEAVY_SPEC.size,
                 color: fac.color, label: HEAVY_SPEC.label };
    sys.patrols = sys.patrols || [];
    var usedHeavy = {};
    sys.patrols.forEach(function (p) { if (p.name) usedHeavy[p.name.replace(/^The /, '')] = true; });
    for (var k = 0; k < n; k++) {
      var A = mine[hr.int(0, mine.length - 1)];
      var rest = mine.filter(function (p) { return p !== A; });
      var B = rest[hr.int(0, rest.length - 1)];
      var hid = 'e' + k;
      var hl = hashedSizeLetter('heavy', hid, (sys && sys.seed) || '');
      sys.patrols.push({
        id: hid, kind: 'police', faction: 'outlaw', heavy: true,
        name: 'The ' + freshName(hr, HEAVY_NAMES, usedHeavy),
        className: HEAVY_SPEC.label, color: fac.color,
        /* Drawn scale follows the letter, as a capital's does, so an L
         * heavy reads as the bigger ship. The beat cops above do NOT scale:
         * they predate this and their size is also their hit radius. */
        size: HEAVY_SPEC.size * (hl === 'l' ? 1.25 : hl === 's' ? 0.8 : 1),
        accel: HEAVY_SPEC.accel,
        hullClass: 'enforcer_heavy',
        sizeLetter: hl,
        rail: { type: 'route', route: patrolRoute(hid, '', spec, A, B, sys, hr) }
      });
    }
  }

  /* --- contraband ---------------------------------------------------------
   * The LAST thing generateSystem does, deliberately: legal traffic and
   * patrol routes are already fixed by the time this runs, so a black
   * market can never get picked up as a freighter's cargo or a mission
   * board's freight (see missions.js, which also excludes it explicitly —
   * belt and braces, since a generation-order guarantee is easy to break
   * by accident later and a filter is not). Own substream, so a port that
   * doesn't get chosen is byte-identical to a build without this feature.
   *
   * Chance scales with the system's OWN crime permissivity, which is the
   * whole point of that number existing: a permissive system has more
   * places willing to move contraband, not just a lower chance of getting
   * caught doing it. A port also needs SOME industrial base (dev > 0.25) —
   * synthesising narcotics or machining arms takes more than a farm. */
  function buildContraband(sys, base) {
    var cr = base.fork('contraband');
    var crime = sys.crimeScore === undefined ? 40 : sys.crimeScore;
    var chance = 0.06 + (crime / 100) * 0.34;   // ~6% at crime 0 up to ~40% at crime 100
    (sys.ports || []).forEach(function (port) {
      if (!port.market || port.market.dev < 0.25) return;
      if (!cr.chance(chance)) return;
      Eco.addBlackMarketRows(port, cr.fork('bm-' + port.id));
    });
    /* A FENCE IN EVERY SYSTEM. Astra, 2026-10-18: there should be a
     * Syndicate-friendly port in every system, so that you don't have to
     * jump to another star system far away just to sell your stolen
     * goods, although jumping to a Syndicate-only system gets you a
     * higher price. Measured first: about one system in six with ports
     * had no back room outside a Guild hall. Those get one at the port
     * least worth watching - the lowest-development market that is not
     * the Guild's - on its own fork, so every back room above and every
     * other port is exactly what it was. The Syndicate-hold premium is
     * the fence's price (claims.js FENCE_*_SYND), not another port. */
    var open = (sys.ports || []).filter(function (p) {
      return p.market && (p.market.role || p.market.roleId) !== 'mining';
    });
    /* A GOLD FARM IS A BACK ROOM TOO (2026-11-03). Economy.plantFarms runs
     * later and marks a Syndicate grow-op blackMarket, so a system whose
     * only back room was going to be a gold farm used to get a fence as
     * well - two in a system the rule meant to give exactly one. Never seen
     * in 120 kawartha systems before stars stage 2; two of 120 after, as
     * wetter, richer worlds grew more farms. goldFarmAt is a hash of the
     * port and reads only what buildGovernment has already fixed, so asking
     * here is the same answer plantFarms will get. */
    var willFarm = function (p) { return !!(Eco.goldFarmAt && Eco.goldFarmAt(p, p.parentBody, sys)); };
    if (open.length && !open.some(function (p) { return p.market.blackMarket || willFarm(p); })) {
      open.sort(function (a, b) {
        return ((a.market.dev || 0) - (b.market.dev || 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
      var fr = base.fork('fence-every');
      Eco.addBlackMarketRows(open[0], fr.fork('bm-' + open[0].id));
      open[0].market.fence = true;     // placed for the stolen-goods trade, not by crime
    }
  }

  /* --- Syndicate runners ---------------------------------------------------
   * Hulls flying the Syndicate's flag OUTSIDE its holds, working the black
   * markets of lawful space.
   *
   * Measured before this existed: across 2,000 systems, ordinary traffic put
   * an outlaw-flagged trader in lawful space exactly zero times — every
   * outlaw port is inside a hold, and a trader flies its home port's flag.
   * So ship-to-ship trade's "dealing with an outlaw hull in their space
   * costs you with the owner" was correct and dormant. Astra: "wake the
   * dormant half, pirates are always trying to get more."
   *
   * WHERE THEY COME FROM is the black market, not a dice roll on every
   * route. A runner is a route that touches a port with contraband rows —
   * the fence is the reason a Syndicate hull is in lawful space at all — and
   * the chance rises with the system's crime score the same way the black
   * market's own chance did. So a clean system has no fence and no runners,
   * and a crooked one has both, which is the honest shape.
   *
   * A RELABEL, NOT A NEW SHIP. The route keeps its manifest, timetable,
   * name and hull: only `route.flag` is set, which ShipTrade.flagOf reads
   * ahead of the home port's flag. Manifests are scheduled deliveries
   * against the destination market, so inventing new cargo here would have
   * moved prices in every seed that already has a career in it. A runner
   * is an ordinary line whose owners are not who the port thinks they are.
   *
   * Own substream, and it runs after everything it reads, so no existing
   * draw moves and no existing route changes anything but its flag. */
  function buildRunners(sys, base) {
    if (sys.pirateHeld) return;                 // a hold's own traffic already flies the flag
    if (!sys.factionById || !sys.factionById.outlaw) return;
    var rr = base.fork('syndicate-runners');
    var crime = sys.crimeScore === undefined ? 40 : sys.crimeScore;
    /* Measured, and the first numbers were wrong by five times. At
     * 0.25 + 0.45·crime a black market is in 85% of lawful systems, routes
     * touching one are over a third of all traffic, and the result was one
     * hull in six in lawful space flying the Syndicate flag — median 21 per
     * system. That is not a few ships trying to get more, it is a merchant
     * marine. This puts them near 3% of lawful traffic: present in most
     * crooked systems, rare in clean ones, worth noticing when you meet one. */
    var chance = 0.03 + (crime / 100) * 0.12;   // ~3% at crime 0, ~15% at crime 100
    var routes = sys.traffic || [];
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i];
      var A = sys.byId[r.from], B = sys.byId[r.to];
      var fence = (A && A.market && A.market.blackMarket) || (B && B.market && B.market.blackMarket);
      /* Drawn for every route, fence or not, so the stream's position does
       * not depend on which ports happen to have black markets. */
      var roll = rr.next();
      if (!fence || roll >= chance) continue;
      r.flag = 'outlaw';
      /* Astra (2026-10-21): "Syndicate runners don't get chased by cops
       * unless they are firing on a civilian vessel as the aggressor. The
       * syndicate pays off the police." So police never scan, hail or chase
       * a runner. The only thing that may ever turn them on one is the
       * runner opening fire on a civilian first. Today no NPC fires on
       * another NPC, so that case cannot arise yet: damageNpc in combat.js
       * has no caller but the player's own guns. */
      r.runner = true;
    }
  }

  /* --- escorts for their own (2026-11-22, ship AI slice 5) ----------------
   * Astra chose both: "heavies ride with runners" and "navy escorts liners".
   * The mercenary escort (buildPatrols, above) is the shape: a patrol on a
   * route with the host's own endpoints and schedule, a minute behind, so
   * the two rails stay together without any AI. `escorting` names the host
   * route, which is what makes them one flight (shipai.js orgOf).
   *
   *   RUNNERS. A Syndicate runner working a lawful system's fence takes a
   *   heavy with her more often where the law is crooked - the more crime,
   *   the more there is to lose, and the less anyone minds a heavy.
   *   LINERS. In an empire's system with law in its sky, a share of liner
   *   runs fly with a cutter alongside: the navy's own warship where the
   *   system has one, otherwise a police interceptor. No law, no escort.
   *
   * Own substream, run after the runners and lanes it reads, drawing for
   * every candidate in a fixed order; adds patrols and moves nothing else. */
  var RUNNER_ESCORT = [0.15, 0.40];   // chance at crime 0 and at crime 100
  var LINER_ESCORT = 0.30;
  var ESCORT_LAG_S = 60;              // a minute behind, like the mercenaries
  function buildEscorts(sys, base) {
    var er = base.fork('escorts');
    var routes = sys.traffic || [];
    sys.patrols = sys.patrols || [];
    var used = {};
    sys.patrols.forEach(function (p) { if (p.name) used[p.name.replace(/^(The|FNS) /, '')] = true; });
    /* A fresh name off the list, and once the list is spent, the same name
     * numbered ("The Underboss 2") - never two hulls with one name. */
    function named(list, prefix) {
      var free = list.some(function (n) { return !used[n]; });
      var n = freshName(er, list, used);
      return free ? prefix + n : numberedName(sys, prefix + n, 2);
    }
    var k = 0;
    var crime = sys.crimeScore === undefined ? 40 : sys.crimeScore;
    var pRun = RUNNER_ESCORT[0] + (RUNNER_ESCORT[1] - RUNNER_ESCORT[0]) * Math.max(0, Math.min(1, crime / 100));
    var outlaw = sys.factionById && sys.factionById.outlaw;
    var lawful = sys.patrols.filter(function (p) {
      return !p.outlaw && p.faction !== 'outlaw' && (p.kind === 'police' || p.kind === 'navy');
    });
    var navy = lawful.filter(function (p) { return p.kind === 'navy'; });
    function shadow(host, spec) {
      var A = sys.byId[host.from], B = sys.byId[host.to];
      if (!A || !B) return null;
      var id = 'esc' + (k++);
      var route = patrolRoute(id, '', spec, A, B, sys, er, (host.t0 || 0) - ESCORT_LAG_S);
      route.cruise = host.cruise; route.layover = host.layover; route.period = host.period;
      return { id: id, route: route };
    }
    /* NEVER THE MAJORITY (generate.js buildPatrols, 2026-11-22): in lawful
     * space a heavy rides only while the outlaws in the sky stay no more
     * than the lawful guns. The liners' escorts are placed first, then the
     * heavies within what is left. Every candidate's roll is drawn first, in
     * route order, so the stream does not depend on who got an escort. */
    var outlawN = sys.patrols.filter(function (p) { return p.outlaw || p.faction === 'outlaw'; }).length;
    var lawN = sys.patrols.filter(function (p) {
      return !p.outlaw && p.faction !== 'outlaw' && (p.kind === 'police' || p.kind === 'navy' || p.kind === 'capital');
    }).length;
    var cands = [];
    for (var c0 = 0; c0 < routes.length; c0++) {
      var rc = routes[c0];
      /* The works' ships (2026-12-26) take no roll: one more here would hand
       * every escort after it a different name and a different ship. */
      var lp = rc.latePort && sys.byId[rc.latePort];
      if (lp && Eco.WORKS && Eco.WORKS[lp.forceRole]) continue;
      if (rc.runner || (rc.cls === 'liner' && !rc.runner)) cands.push({ r: rc, roll: er.next() });
    }
    cands.sort(function (a, b) { return (a.r.runner ? 1 : 0) - (b.r.runner ? 1 : 0); });
    for (var i = 0; i < cands.length; i++) {
      var r = cands[i].r, roll = cands[i].roll;
      var isRunner = !!r.runner;
      if (isRunner) {
        if (!outlaw || roll >= pRun) continue;
        if (!sys.pirateHeld && outlawN + 1 > lawN) continue;
        var hs = { cls: 'police', accel: HEAVY_SPEC.accel, size: HEAVY_SPEC.size, color: outlaw.color, label: HEAVY_SPEC.label };
        var sh = shadow(r, hs);
        if (!sh) continue;
        outlawN++;
        var hl = hashedSizeLetter('heavy', sh.id, (sys && sys.seed) || '');
        sys.patrols.push({
          id: sh.id, kind: 'police', faction: 'outlaw', heavy: true, escorting: r.id,
          name: named(HEAVY_NAMES, 'The '),
          className: HEAVY_SPEC.label, color: outlaw.color,
          size: HEAVY_SPEC.size * (hl === 'l' ? 1.25 : hl === 's' ? 0.8 : 1),
          accel: HEAVY_SPEC.accel, hullClass: 'enforcer_heavy', sizeLetter: hl,
          rail: { type: 'route', route: sh.route }
        });
      } else {
        if (sys.pirateHeld || !lawful.length || roll >= LINER_ESCORT) continue;
        var home = sys.byId[r.from];
        var fac = home && home.faction && home.faction !== 'outlaw' ? home.faction : lawful[0].faction;
        var useNavy = navy.length > 0;
        var cls = useNavy ? PATROL_CLASSES.navy : PATROL_CLASSES.police;
        var ps = { cls: useNavy ? 'navy' : 'police', accel: cls.accel, size: cls.size, color: cls.color, label: cls.label };
        var sp = shadow(r, ps);
        if (!sp) continue;
        lawN++;
        var fobj = sys.factionById && sys.factionById[fac];
        sys.patrols.push({
          id: sp.id, kind: useNavy ? 'navy' : 'police', faction: fac, escorting: r.id,
          name: useNavy ? named(NAVY_NAMES, 'FNS ') : numberedName(sys, 'Shepherd', 1 + er.int(0, 30)),
          /* The class's own label: what she IS. That she is escorting is
           * `escorting`, which the contacts panel reads ("escorting"). */
          className: cls.label,
          color: (fobj && fobj.color) || cls.color,
          size: cls.size, accel: cls.accel,
          rail: { type: 'route', route: sp.route }
        });
      }
    }
  }

  /* --- lanes between the worlds (2026-11-22) -------------------------------
   * Astra: "We need more ships running around in general" - on the lanes
   * and out in the outer system, she said when asked where it felt empty.
   *
   * Measured first (15 kawartha systems): about 39 ships a system are out
   * between worlds, and 89% of them have nobody within a million km. Not
   * too few routes - too long a road for them to meet on. Adding ordinary
   * routes would take some fifty times the traffic to fill it, and every
   * one of them would book a berth and move a market.
   *
   * So a LANE is the road between two worlds, and it carries a STREAM: the
   * busiest route on that pair of worlds, flown again by many hulls spaced
   * out along the same timetable, so a pilot on the lane overtakes and
   * passes them. Busy lanes run thick; every other lane runs thin, which is
   * the passer-by on a quiet road - still a real ship on a real timetable,
   * bound somewhere you can follow her to. Sim.updateLanes works out only
   * the hulls near you; the rest cost nothing. They lie off the ports they
   * serve (outboard: no berth, no queue) and register no deliveries, so no
   * market and no seed's numbers move. No draws here at all. */
  var LANE_BUSY = 5;               // the busiest lanes in a system run thick
  var LANE_GAP_BUSY_KM = 2.5e6;    // a hull every this far along a busy lane, each way
  var LANE_GAP_THIN_KM = 2.0e7;    // and on a quiet one
  var LANE_MAX = 240;              // hulls on one lane, both ways together
  function worldUnderRoot(b, sys) {
    var p = b;
    while (p && p.parentBody && p.parentBody !== sys.root && p.parentBody.kind !== 'barycentre') p = p.parentBody;
    return p || b;
  }
  function buildLanes(sys) {
    sys.lanes = [];
    var pairs = {}, order = [];
    (sys.traffic || []).forEach(function (r) {
      if (r.local || r.oneWay || r.feeder || r.heavy || r.outboard || r.playerPort || r.runner) return;
      var A = sys.byId[r.from], B = sys.byId[r.to];
      if (!A || !B) return;
      var wa = worldUnderRoot(A, sys).id, wb = worldUnderRoot(B, sys).id;
      if (wa === wb) return;
      var key = wa < wb ? wa + '|' + wb : wb + '|' + wa;
      var tons = 0;
      (r.out || []).concat(r.back || []).forEach(function (m) { tons += m.qty || 0; });
      if (!pairs[key]) { pairs[key] = { key: key, routes: [], tons: 0 }; order.push(key); }
      pairs[key].routes.push({ r: r, tons: tons });
      pairs[key].tons += tons;
    });
    var list = order.map(function (k) { return pairs[k]; });
    list.sort(function (a, b) { return (b.tons - a.tons) || (a.key < b.key ? -1 : 1); });
    list.forEach(function (p, i) {
      p.routes.sort(function (a, b) { return (b.tons - a.tons) || (a.r.id < b.r.id ? -1 : 1); });
      var tpl = p.routes[0].r;
      var busy = i < LANE_BUSY;
      var path = (tpl.distance || 1e8) * 1.2;
      var cruising = path / (busy ? LANE_GAP_BUSY_KM : LANE_GAP_THIN_KM);        // under way at once, each way
      var n = Math.round(Math.max(2, Math.min(LANE_MAX, cruising * tpl.period / Math.max(1, 2 * tpl.cruise) * 2)));
      sys.lanes.push({ id: 'L' + i, template: tpl.id, pair: p.key, busy: busy, n: n,
                       headway: tpl.period / (n + 1), routes: p.routes.length });
    });
  }

  /* --- the outer system's working ships (2026-11-22) ------------------------
   * Astra picked all four: ice haulers, prospectors, gas-giant skimmers and
   * survey ships. They work a SITE - the top of a giant's air, its ring, a
   * belt's field, an icy moon, the far edge of the system - and come home
   * to a port, the same two-ended loop your own skimmers fly
   * (Fleet.workRouteFor): the site end is the layover, spent working.
   *
   * Kept OUT of sys.traffic, in sys.workers: they lie off their home port
   * rather than berthing (outboard), carry what they work back, and
   * register no deliveries, so every market, queue and timetable in every
   * seed is what it was. Sim.trafficAll flies them with everything else,
   * so they are seen, hailed, robbed and rescued like any other hull. Own
   * fork; a system with nothing to work has none. */
  var WORKER_NAMES = {
    skim:   ['Updraft', 'Plume', 'Long Breath', 'Stormwalker', 'Downwell', 'Gyre', 'Banded Lady', 'Scoop'],
    ring:   ['Ringcutter', 'Glint', 'Shard', 'Icepick', 'Halo', 'Rime', 'Lathe', 'Splitter'],
    field:  ['Prospect', 'Lucky Strike', 'Assay', 'Tailings', 'Ore Hound', 'Pickaxe', 'Seam', 'Long Shot'],
    ice:    ['Meltwater', 'Glacier', 'Snowline', 'Frost Road', 'Floe', 'Cistern', 'Cold Comfort', 'Thaw'],
    survey: ['Cartographer', 'Plumb Line', 'Far Reach', 'Sounding', 'Theodolite', 'Bearing', 'Parallax', 'Meridian']
  };
  var WORKER_CLASS = {
    skim:   { cls: 'tanker',  label: 'gas skimmer' },
    ring:   { cls: 'hauler',  label: 'ring cutter' },
    field:  { cls: 'shuttle', label: 'prospector' },
    ice:    { cls: 'tanker',  label: 'ice hauler' },
    survey: { cls: 'shuttle', label: 'survey ship' }
  };
  function isGiantBody(b) { return b.type === 'gasGiant' || b.type === 'iceGiant'; }
  function buildWorkers(sys, base) {
    sys.workers = [];
    sys.sites = [];
    var ports = (sys.ports || []).filter(function (p) { return p.market && !(Eco.WORKS && Eco.WORKS[p.forceRole]); });
    if (!ports.length) return;
    var wr = base.fork('workers');
    var root = sys.root, used = {}, n = 0;
    (sys.patrols || []).forEach(function (p) { if (p.name) used[p.name] = true; });
    var starR = function (b) { var w = worldUnderRoot(b, sys); return w.orbit ? w.orbit.a : 0; };
    /* Home: a port over the site's own world if it has one, else the port
     * nearest it in distance from the star. */
    function homeFor(site) {
      var w = worldUnderRoot(site, sys), own = ports.filter(function (p) { return worldUnderRoot(p, sys) === w; });
      if (own.length) return own[0];
      var r = starR(site), best = null, bd = Infinity;
      ports.forEach(function (p) { var d = Math.abs(starR(p) - r); if (d < bd) { bd = d; best = p; } });
      return best;
    }
    function add(kind, home, site, back, lay) {
      if (!home || !site || home === site) return;
      var c = WORKER_CLASS[kind], spec = SHIP_CLASSES[c.cls];
      var parent = commonParent(home, site, sys);
      /* A port in orbit round the very world she works: the trip is from
       * the port's orbit down to the site, not across the system. */
      var ra = radiusAbout(home, parent, sys);
      var rb = parent === site ? site.radius : radiusAbout(site, parent, sys);
      var dist = parent === site ? Math.max(ra - rb, site.radius * 3)
               : home.parentBody === site.parentBody ? Math.max(Math.abs(ra - rb), site.radius * 3)
               : Math.sqrt(ra * ra + rb * rb);
      var cruise = Math.max(600, Math.min(2 * Math.sqrt(dist / spec.accel), 90 * 86400));
      var period = 2 * (cruise + lay);
      var list = WORKER_NAMES[kind], at = wr.int(0, list.length - 1), nm = null;
      for (var k = 0; k < list.length * 4 && !nm; k++) {
        var cand = list[(at + k) % list.length] + (k >= list.length ? ' ' + (1 + Math.floor(k / list.length)) : '');
        if (!used[cand]) nm = cand;
      }
      nm = nm || list[at];
      used[nm] = true;
      sys.workers.push({
        id: 'w' + (n++), name: nm, kind: 'work', work: kind,
        cls: c.cls, className: c.label, size: spec.size * wr.range(0.7, 1.0), color: spec.color,
        from: home.id, to: site.id, parentId: parent.id, local: home.parentBody === site.parentBody,
        cruise: cruise, layover: lay, period: period, t0: wr.range(0, period),
        out: [], back: back, distance: dist,
        outboard: true, siteId: site.id, siteKind: kind
      });
    }
    var H = (Eco && Eco.FUEL_ID) || 'hydrogen';
    /* Giants: skimmers in the air, cutters in the ring. */
    sys.bodies.filter(isGiantBody).forEach(function (g) {
      var home = homeFor(g);
      var ns = wr.int(1, 3);
      for (var i = 0; i < ns; i++) add('skim', home, g, [{ cid: H, qty: Math.round(wr.range(40, 160)) }], wr.range(0.4, 1.6) * 86400);
      if (g.ring) {
        var ice = g.ring.ice === undefined ? 0.5 : g.ring.ice, nc = wr.int(0, 2);
        for (var j = 0; j < nc; j++) {
          var q = wr.range(30, 120);
          add('ring', home, g, [{ cid: 'water', qty: Math.round(q * ice) }, { cid: 'ores', qty: Math.round(q * (1 - ice)) }]
                .filter(function (l) { return l.qty > 0; }), wr.range(0.6, 2.0) * 86400);
        }
      }
    });
    /* Belts and trojans: prospectors in a field. A field is not a body, so
     * it is given a site that flies where Rings.fieldCenter says it is. */
    (sys.belts || []).forEach(function (belt) {
      if (!belt.fields || !belt.fields.length) return;
      var np = wr.int(1, 3);
      for (var i = 0; i < np; i++) {
        var f = belt.fields[wr.int(0, belt.fields.length - 1)];
        var site = sys.byId['site:' + f.id];
        if (!site) {
          /* `orbit.a` is only a size for the timetable (radiusAbout); where
           * the site is comes from Rings.fieldCenter (Sim.bodyStateAt). */
          site = { id: 'site:' + f.id, name: f.name, kind: 'site', site: 'field', fieldRef: f,
                   radius: f.radius || 50, mass: 0, parentBody: root,
                   orbit: { a: (belt.inner + belt.outer) / 2, parent: root.id } };
          sys.byId[site.id] = site;
          sys.sites.push(site);
        }
        var q2 = wr.range(8, 40), metal = f.metal === undefined ? 0.5 : f.metal, fice = f.ice || 0;
        add('field', homeFor({ orbit: { a: (belt.inner + belt.outer) / 2 }, parentBody: root }) || ports[0], site,
            [{ cid: 'ores', qty: Math.round(q2 * (1 - fice)) }, { cid: 'rare', qty: Math.round(q2 * metal * 0.15) },
             { cid: 'water', qty: Math.round(q2 * fice) }].filter(function (l) { return l.qty > 0; }),
            wr.range(1, 4) * 86400);
      }
    });
    /* Ice from past the frost line, hauled to wherever people drink. */
    var frost = sys.frostLine || 0;
    var icy = sys.bodies.filter(function (b) { return b.kind === 'moon' && frost && starR(b) > frost && !b.surface; });
    var hz = ((sys.hzInner || 0) + (sys.hzOuter || 0)) / 2;
    var thirsty = ports.slice().sort(function (a, b) { return (Math.abs(starR(a) - hz) - Math.abs(starR(b) - hz)) || (a.id < b.id ? -1 : 1); })[0];
    icy.slice(0, 3).forEach(function (m) {
      var nh = wr.int(0, 2);
      for (var i = 0; i < nh; i++) add('ice', thirsty, m, [{ cid: 'water', qty: Math.round(wr.range(120, 400)) }], wr.range(0.8, 2.5) * 86400);
    });
    /* And out to the edge: whoever is mapping it. The farthest world, from
     * the port with the most going on. */
    var far = sys.bodies.filter(function (b) { return b.parentBody === root && b.kind === 'planet'; })
      .sort(function (a, b) { return starR(b) - starR(a); })[0];
    if (far && frost && starR(far) > frost * 2) {
      var hub = ports.slice().sort(function (a, b) { return ((b.market.dev || 0) - (a.market.dev || 0)) || (a.id < b.id ? -1 : 1); })[0];
      var nv = wr.int(1, 2);
      for (var v = 0; v < nv; v++) add('survey', hub, far, [], wr.range(3, 10) * 86400);
    }
  }

  function isStation(b) { return b.kind === 'station'; }

  /* One station in a clean orbit above `host`, placed so it does not share a
   * radius with any port already there. Returns null rather than crowding
   * the sky when there is genuinely no room left inside the Hill sphere —
   * a port that would be torn away by the star is not a port. */
  function makeStation(host, star, rng, usedAxes) {
    var hHill = hillRadius(host.mass, star.mass, host.orbit.a, host.orbit.e);
    var lo = host.radius * 1.15;
    var hi = Math.min(hHill * 0.30, host.radius * 22);
    if (hi <= lo * 1.25) return null;

    /* Try a few radii and keep the first that is comfortably clear of every
     * existing port. Two docks 200 km apart would be one dock with extra
     * steps, and worse, their orbital periods would be near-identical so
     * they would never actually pass each other. */
    var aStation = null;
    for (var attempt = 0; attempt < 14; attempt++) {
      var trial = rng.range(lo * 1.05, hi);
      var ok = true;
      for (var u = 0; u < usedAxes.length; u++) {
        var ratio = trial / usedAxes[u];
        if (ratio > 0.82 && ratio < 1.22) { ok = false; break; }
      }
      if (ok) { aStation = trial; break; }
    }
    if (aStation === null) return null;

    var stEcc = rng.range(0, 0.004);
    if (aStation * (1 - stEcc) < host.radius * 1.08) aStation = host.radius * 1.12;
    var stRadius = rng.range(0.6, 3.2) * STATION_SCALE;

    return {
      id: null,   // caller assigns, so ids stay dense and in creation order
      name: rng.pick(STATION_PRE) + ' ' + rng.pick(STATION_SUF),
      kind: 'station', type: 'station', typeName: 'Station',
      mass: rng.range(4e8, 9e9),
      radius: stRadius,
      color: '#f2f7ff',
      docking: true,
      dockCaptureRadius: Math.max(DOCK_CAPTURE_MIN, stRadius * 4),
      dockMaxSpeed: 0.006,
      orbit: {
        parent: host.id, a: aStation, e: stEcc,
        inc: rng.range(0, 6) * DEG,
        lan: rng.angle(), argp: rng.angle(), m0: rng.angle()
      },
      children: []
    };
  }

  /* --- economy ----------------------------------------------------------
   * Development level is a property of the WORLD, not of the port, so both
   * ports above the same planet agree about how built-up it is and trade
   * accordingly. Everything downstream — what can be manufactured, how much
   * radioactive waste accumulates, what the luxuries cost — comes off that
   * one number. See economy.js. */
  function buildEconomy(sys, base) {
    var er = base.fork('economy');
    var i;

    for (i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'planet' && b.kind !== 'moon') continue;
      var dr = er.fork('dev-' + b.id);
      var dev = Eco.developmentOf(b, dr);
      b.economy = { dev: dev, pop: Eco.populationOf(b, dev) };
    }

    sys.ports = sys.bodies.filter(isStation);
    for (i = 0; i < sys.ports.length; i++) {
      var port = sys.ports[i];
      /* parentBody rather than orbit.parent: a surface port has no orbit at
       * all, and every port needs a host to take its economy from. finalize
       * sets parentBody for everything, so it is the one lookup that works
       * for both kinds. */
      var host = port.parentBody;
      Eco.buildPortMarket(port, host, sys, er.fork('mkt-' + port.id));
    }

    priceFuelByHaulage(sys);

    /* Guarantee somewhere to dump the waste. A system where every port is a
     * producer and none will take it is a dead-end mechanic: the player
     * would see the payout, fill the hold, and then discover there is
     * nowhere in the system to unload. Promote the least-developed port. */
    if (!Eco.wasteSinks(sys).length && sys.ports.length) {
      var worst = sys.ports[0];
      for (i = 1; i < sys.ports.length; i++) {
        if (sys.ports[i].market.dev < worst.market.dev) worst = sys.ports[i];
      }
      var row = worst.market.rows.waste;
      row.sink = true;
      row.cons = Math.max(row.cons, row.prod * 4 + 20);
      row.cap = Math.max(row.cap, 900);
      worst.market.role = 'reprocessing';
      worst.market.roleName = 'Reprocessing plant';
      /* AND IT RECLAIMS LIKE ANY OTHER PLANT. A port promoted here used to
       * be a reprocessing plant in name and a hole in the ground in fact:
       * it took the drums and produced nothing, because the reclaim line is
       * derived in buildPortMarket and this promotion happens afterwards.
       * Twelve of the plants in a 120-system sweep were this one. */
      var fis = worst.market.rows.fissile;
      if (!fis) {
        fis = worst.market.rows.fissile =
          { id: 'fissile', prod: 0, cons: 0, cap: 0, local: 1,
            value: Eco.BY_ID.fissile.base };
        worst.market.order.push('fissile');
        worst.market.order.sort(function (a, b) {
          return (Eco.BY_ID[a].tier - Eco.BY_ID[b].tier) ||
                 (Eco.BY_ID[a].base - Eco.BY_ID[b].base);
        });
      }
      var gain = row.cons / 2;                 // Eco.WASTE_PER_FISSILE
      fis.prod += gain;
      fis.cap = Math.max(fis.cap, Math.round(gain * 8 + 120));
      worst.market.reclaim = (worst.market.reclaim || 0) + gain;
    }
  }

  /* --- traffic ----------------------------------------------------------
   * Other ships, and the reason they are going anywhere.
   *
   * These are ON RAILS in exactly the sense the planets are: a route is a
   * timetable, and a ship's position is a pure function of t evaluated from
   * it (see Sim.trafficState). Nothing is integrated, so nothing drifts,
   * nothing needs culling logic to stay correct while you are not looking,
   * and a freighter you watched depart is still exactly where the timetable
   * says it should be after you skip six months of game time.
   *
   * Routes are not decorative. Their manifests are registered as scheduled
   * deliveries against the destination port's market, so the sawtooth you
   * see in a price chart is that specific ship arriving. */
  var SHIP_CLASSES = {
    shuttle:   { size: 0.030, color: '#9fd4ff', accel: 0.0035, label: 'shuttle' },
    freighter: { size: 0.120, color: '#d8c79a', accel: 0.0013, label: 'freighter' },
    tanker:    { size: 0.150, color: '#a8d8c0', accel: 0.0011, label: 'tanker' },
    hauler:    { size: 0.090, color: '#c9a2a2', accel: 0.0016, label: 'waste hauler' },
    /* People, not tonnage. A liner runs between two settled worlds, which
     * is the only run where there are enough people who want to go. It is
     * fast for its size because passengers will not sit through a
     * freighter's fortnight, and it is the brightest thing in the sky —
     * the model carries hundreds of self-lit windows. */
    liner:     { size: 0.145, color: '#cfe4ff', accel: 0.0021, label: 'liner' },
    /* THE BIGGEST THING AT A DOCK, and the only class in this table that
     * exists for how it LOOKS rather than for what it carries. Astra:
     * "there are not enough big ships floating near space ports." A bulk
     * carrier lies off the station on station-keeping for days at a time,
     * which is the silhouette that makes a port read as a port rather than
     * as a lit box with couriers around it.
     *
     * Slow even for its size: nothing this big is in a hurry, and a long
     * cruise is a long time spent visible on the apron at either end. */
    bulk:      { size: 0.230, color: '#b9c0cc', accel: 0.0008, label: 'bulk carrier' }
  };

  /* ---- HALF-FULL HOLDS (2026-10-30) --------------------------------------
   * Astra: "half-full holds that arrive at a rate commensurate with that,
   * and have less XL size haulers." A ship is drawn at her route's size and
   * now walked at it too (render.js), and her hold holds what a hold that
   * size holds — her hull's capacity times the square of how much longer
   * she is than her fitted length (the bay runs aft and widens with her
   * beam; its height does not grow). Measured across 80 seeds before this:
   * waste haulers drawn at a median 95 m were 9% full, freighters 27%,
   * tankers 29%, and local shuttles carried three times what a shuttle
   * holds.
   *
   * So each route's ship is SIZED FOR HER LOAD: as long as it takes for the
   * heavier of her two legs to fill her to `fill` (42-62%, her own), held
   * between her hull's fitted length and her class's longest. Inside those
   * bounds the timetable does not move. Where a bound bites — a load too
   * light for even the smallest hull, or too heavy for the biggest — she
   * runs LESS or MORE often instead, and every leg's tonnage moves by the
   * same factor, so what reaches every market per day is exactly what it
   * was: the half-full hold arrives at the rate the trade pays for.
   *
   * The table is the hulls these classes are flown as (combat.js HULLS:
   * cargoCap; hullfit.js: fitted length). The suite checks the two agree. */
  var CLASS_HOLD = {
    shuttle:   { len: 25, cap: 30,  max: 70 },
    freighter: { len: 35, cap: 160, max: 150 },
    hauler:    { len: 31, cap: 180, max: 110 },
    tanker:    { len: 51, cap: 280, max: 190 },
    liner:     { len: 80, cap: 120, max: 190 }
  };
  var HOLD_FILL = [0.42, 0.62];
  var PERIOD_SLOWER_MAX = 3;          // never fewer than a third of the trips
  /* A hold of class `cls` at `lengthM` metres, in tonnes. */
  function holdCapacity(cls, lengthM) {
    var H = CLASS_HOLD[cls];
    if (!H) return 0;
    var k = Math.max(1, lengthM / H.len);
    return H.cap * k * k;
  }
  function tonnesOf(m) {
    var s = 0;
    for (var i = 0; m && i < m.length; i++) s += m[i].qty > 0 ? m[i].qty : 0;
    return s;
  }
  /* Size `route` to her load, and when `retime`, move her period (and so
   * her layover) where a size bound bites, scaling her manifests with it.
   * Draws one number from `hf` whatever happens, so the stream does not
   * depend on which branch ran. */
  function sizeForLoad(route, hf, retime, minLayover) {
    var f = HOLD_FILL[0] + (HOLD_FILL[1] - HOLD_FILL[0]) * hf.next();
    var H = CLASS_HOLD[route.cls];
    var load = Math.max(tonnesOf(route.out), tonnesOf(route.back));
    if (!H || !(load > 0)) return;
    var want = H.len * Math.sqrt(Math.max(1, load / f / H.cap));
    var L = Math.max(H.len, Math.min(H.max, want));
    var cap = holdCapacity(route.cls, L);
    if (retime && Math.abs(load - f * cap) > 0.1 * f * cap) {
      var m = f * cap / load;
      var minP = 2 * (route.cruise + (minLayover || 0));
      var newP = Math.max(minP, Math.min(route.period * PERIOD_SLOWER_MAX, route.period * m));
      m = newP / route.period;
      if (Math.abs(m - 1) > 1e-6) {
        route.period = newP;
        route.layover = newP / 2 - route.cruise;
        [route.out, route.back].forEach(function (man) {
          for (var i = 0; man && i < man.length; i++) man[i].qty *= m;
        });
      }
    }
    /* A load the biggest of her class cannot carry, even run as often as
     * her crossing allows: she is the rare one longer than her class's
     * longest, rather than a hold that is fuller than full. */
    var after = Math.max(tonnesOf(route.out), tonnesOf(route.back));
    if (after > 0.95 * cap) {
      L = H.len * Math.sqrt(Math.max(1, after / 0.9 / H.cap));
      cap = holdCapacity(route.cls, L);
    }
    route.size = L / 1000;
    route.holdCap = cap;
  }

  var LINE_NAMES = ['Ardent', 'Coldwater', 'Fenwick', 'Halcyon', 'Ironwake', 'Juno',
                    'Kestrel', 'Lodestar', 'Mirefast', 'Northlight', 'Overwater',
                    'Pilgrim', 'Quillon', 'Redsail', 'Slipstream', 'Tallow'];
  var HULL_NAMES = ['Carrier', 'Runner', 'Drover', 'Packet', 'Barge', 'Clipper',
                    'Lighter', 'Tender', 'Wain'];

  function commonParent(a, b, sys) {
    var chain = {};
    var p = a;
    while (p) { chain[p.id] = true; p = p.parentBody; }
    p = b;
    while (p) { if (chain[p.id]) return p; p = p.parentBody; }
    return sys.root;
  }

  /* What would A actually send to B? Whatever A has a surplus of that B is
   * short of — which is the same question the price function answers, so
   * the freighters and the player are reading the same market. */
  function manifestFor(from, to, rng) {
    var out = [];
    var order = from.market.order;
    for (var i = 0; i < order.length; i++) {
      var cid = order[i];
      var src = from.market.rows[cid];
      var dst = to.market.rows[cid];
      if (!src || !dst) continue;
      if (!src.exporter || !dst.importer) continue;
      out.push({ cid: cid, score: (src.prod - src.cons) + (dst.cons - dst.prod) });
    }
    out.sort(function (x, y) { return y.score - x.score; });
    return out.slice(0, 3).map(function (e) {
      return { cid: e.cid, qty: Math.max(12, e.score * rng.range(0.8, 2.4)) };
    });
  }

  /* A settled world with a real population — the only place a passenger
   * run has anyone to carry. Reads the same `dev` the rest of the file
   * treats as tech level rather than inventing a second measure. */
  function settled(port) {
    if (!port || !port.parentBody || !port.parentBody.habitable) return false;
    var dev = (port.market && typeof port.market.dev === 'number') ? port.market.dev : 0;
    return dev > 0.5;
  }

  function classifyRoute(manifest, local, A, B) {
    var hasWaste = false, hasFuel = false, bulk = 0;
    for (var i = 0; i < manifest.length; i++) {
      if (manifest[i].cid === 'waste') hasWaste = true;
      if (manifest[i].cid === 'hydrogen') hasFuel = true;
      bulk += manifest[i].qty;
    }
    if (hasWaste) return 'hauler';
    if (hasFuel && bulk > 200) return 'tanker';
    /* A liner takes over a light interplanetary run that touches a settled
     * world. ONE end, not both — measured across ten systems, only about a
     * fifth of ports sit on a habitable world, roughly two per system, and
     * two DIFFERENT settled worlds in the same system is rare enough that
     * requiring both ends produced zero liners anywhere. Which is the right
     * answer to a different question: the run between two settled worlds is
     * an interstellar one, and this game's traffic is per-system.
     *
     * So the liner is what carries people between the world they live on
     * and everywhere else in its system — including the orbital port where
     * they would catch something going further. It still carries whatever
     * the manifest says, because deliveries are registered the same way
     * whatever hull flies them: this changes what you SEE without touching
     * a single price. */
    if (!local && bulk < 420 && (settled(A) || settled(B))) return 'liner';
    if (local && bulk < 400) return 'shuttle';
    return 'freighter';
  }

  function buildTraffic(sys, base) {
    var tr = base.fork('traffic');
    var ports = sys.ports || [];
    sys.traffic = [];
    if (ports.length < 2) return;

    var pairs = [];
    var i, j;

    /* Local hops first — two ports above the same world is the busiest and
     * most visible traffic in the game, because it is the traffic you can
     * actually watch cross the sky while parked in orbit. */
    for (i = 0; i < ports.length; i++) {
      for (j = i + 1; j < ports.length; j++) {
        if (ports[i].parentBody !== ports[j].parentBody) continue;
        pairs.push({ a: ports[i], b: ports[j], local: true, score: 1e9 });
      }
    }

    /* Then interplanetary runs, ranked by how badly each end wants what the
     * other has. A route nobody would fly is not worth drawing. */
    for (i = 0; i < ports.length; i++) {
      for (j = i + 1; j < ports.length; j++) {
        if (ports[i].parentBody === ports[j].parentBody) continue;
        var mOut = manifestFor(ports[i], ports[j], tr);
        var mBack = manifestFor(ports[j], ports[i], tr);
        var score = 0;
        for (var k = 0; k < mOut.length; k++) score += mOut[k].qty;
        for (var k2 = 0; k2 < mBack.length; k2++) score += mBack[k2].qty;
        if (score < 1) continue;
        pairs.push({ a: ports[i], b: ports[j], local: false, score: score,
                     out: mOut, back: mBack });
      }
    }

    /* Waste runs are added explicitly rather than left to the surplus/
     * shortage matcher: a reprocessing plant "wants" waste in a sense no
     * price signal expresses well, and these are the routes that make the
     * disposal contract legible to a player watching the sky. */
    var sinks = Eco.wasteSinks(sys);
    for (i = 0; i < ports.length && sinks.length; i++) {
      var producer = ports[i];
      var wrow = producer.market.rows.waste;
      if (!wrow || wrow.sink || wrow.prod < 4) continue;
      var sink = sinks[tr.int(0, sinks.length - 1)];
      if (sink === producer) continue;
      pairs.push({ a: producer, b: sink, local: producer.parentBody === sink.parentBody,
                   score: 5e8, out: [{ cid: 'waste', qty: wrow.prod * tr.range(3, 9) }],
                   back: [] });
    }

    pairs.sort(function (x, y) { return y.score - x.score; });
    var maxRoutes = Math.min(28, 6 + ports.length * 3);
    pairs = pairs.slice(0, maxRoutes);
    var hf = tr.fork('holdfill');

    for (i = 0; i < pairs.length; i++) {
      var pr = pairs[i];
      var A = pr.a, B = pr.b;
      var out = pr.out || manifestFor(A, B, tr);
      var back = pr.back || manifestFor(B, A, tr);
      var cls = classifyRoute(out.concat(back), pr.local, A, B);
      var spec = SHIP_CLASSES[cls];

      var parent = commonParent(A, B, sys);
      /* Nominal trip distance. For two ports above the same world it is the
       * chord between their orbits; between worlds it is the RMS separation
       * of two circular orbits, sqrt(a1^2 + a2^2), which is the honest
       * average rather than the best or worst case. */
      var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
      var dist = pr.local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
                          : Math.sqrt(ra * ra + rb * rb);
      /* Constant-acceleration crossing: accelerate to the midpoint, flip,
       * decelerate. t = 2*sqrt(d/a). Not simulated — this is the number the
       * timetable is built from, and the eased interpolation in
       * Sim.trafficState reproduces the same accel/coast/decel shape. */
      var cruise = 2 * Math.sqrt(dist / spec.accel);
      cruise = Math.max(600, Math.min(cruise, 90 * 86400));
      var layover = (pr.local ? tr.range(0.15, 1.1) : tr.range(0.8, 4.0)) * 86400;
      var period = 2 * (cruise + layover);

      var route = {
        id: 'r' + i,
        name: tr.pick(LINE_NAMES) + ' ' + tr.pick(HULL_NAMES),
        cls: cls, className: spec.label,
        size: spec.size * tr.range(0.8, 1.3),
        color: spec.color,
        from: A.id, to: B.id, parentId: parent.id,
        local: !!pr.local,
        cruise: cruise, layover: layover, period: period,
        t0: tr.range(0, period),
        out: out, back: back,
        distance: dist
      };
      sys.traffic.push(route);
      /* Her size from her load, and her timetable with it where a size
       * bound bites (HALF-FULL HOLDS, above). Its own fork: the draws above
       * are the ones they always were. */
      sizeForLoad(route, hf, true, pr.local ? 0.1 * 86400 : 0.5 * 86400);

      /* Register the manifests as scheduled deliveries so the market model
       * knows when this ship's cargo lands. The outbound leg arrives at B
       * at t0 + cruise; the return leg arrives at A at t0 + 2*cruise +
       * layover. Both repeat every period. */
      registerDeliveries(B, route.out, route.t0, route.cruise, route.period);
      registerDeliveries(A, route.back, route.t0, 2 * route.cruise + route.layover, route.period);
    }

    fillLocalHolds(sys, tr, ports);
    buildFeeders(sys, tr, ports);
    buildHeavies(sys, tr, ports);
    buildFamilyFeeders(sys, tr, ports);
    /* LAST, so it sees the heavies too. A liner lying off a station with
     * four hundred people aboard is the same object as one under way with
     * four hundred people aboard, and the pass that fills them has no
     * reason to know which list a route came from. */
    fillLinerSeats(sys, tr);
    /* And the ferries: people where people want to go (appeal.js). */
    fillShuttleSeats(sys, tr);
  }

  /* ---- shuttles carry people (2026-11-20) --------------------------------
   * Astra, 2026-10-17: worlds with "nice weather and a good view have more
   * passenger destinations ... This also gives the shuttle a purpose because
   * right now it's a ship class with a model and no use."
   *
   * A feeder between two docks over the same world carries souls in
   * proportion to that world's appeal: none on a harsh one (crew and freight
   * only), up to SHUTTLE_SEATS on a postcard. The souls are what makes her a
   * passenger ship to everything that already reads them - the ship AI's
   * role, the crew you meet aboard, a rescue's stakes.
   *
   * Its own fork, after everything, like fillLinerSeats: no route, time or
   * hold moves in any seed. Nothing here is registered with a market. */
  var SHUTTLE_SEATS = 24;
  var SHUTTLE_SEATS_FROM = 0.3;       // appeal below this: nobody rides for pleasure
  function fillShuttleSeats(sys, tr) {
    var Ap = global.Appeal || (typeof require !== 'undefined' ? require('./appeal.js') : null);
    if (!Ap) return;
    var sr = tr.fork('shuttle-seats');
    var routes = sys.traffic || [], memo = {};
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i];
      if (!r.feeder || r.cls !== 'shuttle' || r.souls) continue;
      var jitter = sr.range(0.6, 1.4);      // drawn for every feeder, so order never matters
      var world = sys.byId ? sys.byId[r.parentId] : null;
      if (!world) continue;
      if (!(r.parentId in memo)) { var a = Ap.of(sys, world); memo[r.parentId] = a ? a.score : 0; }
      var score = memo[r.parentId];
      if (score < SHUTTLE_SEATS_FROM) continue;
      r.souls = Math.max(2, Math.round(SHUTTLE_SEATS * score * jitter));
    }
  }

  /* ---- a port that was not there at generation (stations.js) -----------
   * A station the player founds joins a system long after generateSystem
   * ran. attachPort does for one body what finalize did for all of them,
   * and puts it in every list the flight loop reads: the host's children,
   * sys.bodies/byId, sys.ports, and sys.pads when it is on a surface.
   * Nothing else in the system moves. */
  /* ---- THE INSTALLATIONS NOBODY LISTS (2026-11-10) -----------------------
   *
   * Astra: "we can use the magnetometer to detect space ports in systems you
   * don't have a chart for, especially for classified military or corporate
   * outposts."
   *
   * A black site is a REAL PORT - it has a market and you can dock at it -
   * that appears on no chart, no nav list and no manifest until an
   * instrument finds it. Three sorts, and which one a system gets follows
   * from who holds it: a fleet keeps LISTENING POSTS, an industrial power
   * keeps WORKS it does not put on paper, and the Syndicate keeps CACHES.
   *
   * WHERE: far out and off the plane. The inner system is where everybody
   * already is, so a thing you do not want found goes round the outermost
   * world on a high, steeply inclined orbit. That is also the honest reason
   * a magnetometer is what finds it: out there, there is nothing else whose
   * field it could be, and a reactor on a dark rock is the only artificial
   * thing for a hundred million kilometres.
   *
   * LAST, AND THROUGH attachPort. Every draw comes out of its own substream
   * and the station is bolted on after everything else is decided, so every
   * seed that predates this generates exactly the bodies it always did -
   * same ids, same orbits, same markets, same traffic. opts.noBlackSites
   * leaves them out entirely and the suite proves nothing else moves. */
  var SITE_KINDS = {
    listening: {
      label: 'Naval listening post', ink: '#b8c6d8',
      pre: ['Relay', 'Picket', 'Watch', 'Listening Post', 'Station', 'Array', 'Post'],
      suf: ['Kestrel', 'Harrier', 'Vigil', 'Longshore', 'Aldrin', 'Wake', 'Sentinel',
            'Tern', 'Merlin', 'Osprey', 'Lanner', 'Saker', 'Hobby', 'Shrike',
            'Nine', 'Eleven', 'Nineteen', 'Twenty-Three'],
      note: 'A fleet ear, pointed at somebody. No flag, no beacon, no answer on the public channels.'
    },
    works: {
      label: 'Unlisted works', ink: '#ffd36b',
      pre: ['Site', 'Works', 'Annexe', 'Facility', 'Plant', 'Shop', 'Bench'],
      suf: ['Seven', 'Fourteen', 'Twelve', 'Nine', 'Thirty-One', 'Four', 'Twenty',
            'Two', 'Six', 'Eighteen', 'Twenty-Seven', 'Forty', 'Fifty-Two',
            'Ayre', 'Candell', 'Mossgate', 'Rew', 'Thorn'],
      note: 'Somebody’s works, built where no inspector files a report. The books it keeps are not the ones it shows.'
    },
    cache: {
      label: 'Syndicate cache', ink: '#ff9f7a',
      pre: ['The', 'The', 'The', 'Cache'],
      suf: ['Hollow', 'Quiet', 'Long Room', 'Understair', 'Backstep', 'Larder',
            'Coalhole', 'Dry Store', 'Cellar', 'Back Room', 'Lockup', 'Deep Shelf',
            'Low Door', 'Quiet Berth', 'Keeping Place'],
      note: 'A hole the Syndicate keeps full. Nobody asks what came in, and nobody writes down what goes out.'
    }
  };
  var SITE_KIND_IDS = ['listening', 'works', 'cache'];

  /* The world a site hides behind: the outermost thing big enough to orbit,
   * because that is the dark end of the system and the long way from
   * anybody's shipping lane. */
  function outerHost(sys) {
    var best = null, bestA = -1;
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'planet') continue;
      var a = (b.orbit && b.orbit.a) || 0;
      if (a > bestA) { bestA = a; best = b; }
    }
    return best;
  }

  function quietBerth(pt) {
    if (pt.livery !== 'navy' && pt.livery !== 'syn') return;
    pt.classified = { kind: pt.livery === 'syn' ? 'cache' : 'listening',
                      label: pt.livery === 'syn' ? 'Syndicate berth' : 'Naval berth',
                      unlisted: true, host: true };
  }
  function buildBlackSites(sys, base, opts) {
    sys.blackSites = [];
    /* Existing military ports in a restricted system go quiet too: a
     * warship yard's own berths are not on the sheets a broker sells. */
    var restricted = opts && opts.restricted ? opts.restricted : null;
    if (restricted) {
      for (var p = 0; p < (sys.ports || []).length; p++) {
        quietBerth(sys.ports[p]);
      }
    }

    /* THE GALAXY DECIDES, NOT THE SYSTEM (2026-11-10). Astra: "there
     * shouldn't be more than maybe five or ten black sites per
     * organization per empire" - a cap on the whole map, which a
     * per-system roll cannot express at all. galaxy.js assignBlackSites
     * allocates them against that budget and hands each star its own; this
     * builds what it is handed and decides nothing. A system generated
     * without a galaxy round it (a bare seed, as several suites use) hides
     * nothing, which is the honest answer: there is no empire there to
     * have hidden anything.
     *
     * AND SOME ARE NOT BUILT AT ALL YET. Astra: "a few of them shouldn't
     * even be generated until you're supposed to be looking for them." A
     * gated site is allocated and fixed - same seed, same star, same sort
     * - but it does not exist in the world until a career has been pointed
     * at it (opts.reveal, keyed by the site's id). */
    var spec = opts && opts.blackSite;
    if (!spec) return;
    if (spec.gated && !(opts.reveal && opts.reveal[spec.id])) return;
    var host = outerHost(sys);
    if (!host) return;
    var rng = base.fork('blacksites');
    var kindId = spec.kind;
    var K2 = SITE_KINDS[kindId] || SITE_KINDS.works;

    var srng = rng.fork('site-' + host.id);
    var hHill = hillRadius(host.mass, (sys.root && sys.root.mass) || host.mass * 1e6,
                           host.orbit.a, host.orbit.e);
    var a = host.radius * srng.range(7, 16);
    if (a > hHill * 0.35) a = Math.max(host.radius * 3, hHill * 0.3);
    var stRadius = srng.range(0.35, 1.1) * STATION_SCALE;
    var name = srng.pick(K2.pre) + ' ' + srng.pick(K2.suf);

    var site = {
      id: spec.id,
      name: name,
      kind: 'station', type: 'station', typeName: K2.label,
      mass: srng.range(2e8, 2e9),
      radius: stRadius,
      color: K2.ink,
      docking: true,
      dockCaptureRadius: Math.max(DOCK_CAPTURE_MIN, stRadius * 4),
      dockMaxSpeed: 0.006,
      faction: spec.faction ||
        (kindId === 'cache' ? ((sys.outlaw && sys.outlaw.id) || 'outlaw')
                            : ((opts && opts.faction && opts.faction.id) || 'outlaw')),
      forceRole: 'orbital',
      /* THE FLAG THAT KEEPS IT OFF EVERY LIST. Read by the nav list, the
       * manifest, the orbit map and the chart; cleared for the player by
       * finding it, never by anything the generator does. */
      classified: { kind: kindId, label: K2.label, note: K2.note, unlisted: true },
      orbit: {
        parent: host.id, a: a, e: srng.range(0, 0.02),
        /* STEEPLY OFF THE PLANE. Everything else in the system orbits
         * within a few degrees of the ecliptic; this does not, which is
         * most of why nobody has tripped over it. */
        inc: srng.range(22, 61) * DEG,
        lan: srng.angle(), argp: srng.angle(), m0: srng.angle()
      },
      children: []
    };
    attachPort(sys, host, site);
    if (Eco.buildPortMarket) Eco.buildPortMarket(site, host, sys, srng.fork('mkt'));
    dressPort(sys, site, srng.fork('dress'));
    /* AND NO PUBLIC TRAFFIC CALLS HERE, for free: buildTraffic laid the
     * timetable down hundreds of lines above, off the ports that existed
     * then, and a port attached afterwards is simply not on it. Nothing to
     * suppress, which is the right kind of quiet. */
    sys.blackSites.push(site);
  }

  function attachPort(sys, host, port) {
    if (!sys || !host || !port || sys.byId[port.id]) return port;
    if (!host.children) host.children = [];
    host.children.push(port);
    port.children = port.children || [];
    port.depth = (host.depth || 0) + 1;
    port.parentBody = host;
    port.mu = V.G * port.mass;
    if (port.orbit) port.orbit.period = K.period(port.orbit.a, host.mu + port.mu);
    sys.bodies.push(port);
    sys.byId[port.id] = port;
    if (sys.ports && sys.ports.indexOf(port) < 0) sys.ports.push(port);
    if (port.surface && sys.pads && sys.pads.indexOf(port) < 0) sys.pads.push(port);
    if (sys._cache) sys._cache.t = NaN;
    sys._traffic = null; sys._ships = null;
    return port;
  }

  /* ITS OWN TRAFFIC, AND NOBODY ELSE'S MOVES. Rebuilding the timetable
   * with one more port would reshuffle every ship in the system, so a
   * freighter half way across the sky would jump the moment a station
   * opened. Instead the new port gets routes of its own, built exactly as
   * buildTraffic builds them - local hops to every port above the same
   * world, then the best interplanetary pairs by what each end wants -
   * with their clocks starting the day she opens (t0 = opensAt): her
   * first ships leave her berths that day. Ids are 'ps|<port>|<n>'. */
  var PORT_ROUTES_MAX = 4;
  function addPortRoutes(sys, port, rng, opensAt) {
    if (!sys || !port || !port.market) return [];
    sys.traffic = sys.traffic || [];
    var pre = 'ps|' + port.id + '|';
    sys.traffic = sys.traffic.filter(function (r) { return String(r.id).indexOf(pre) !== 0; });
    /* The four works send their ships to everybody, and nobody who was here
     * first sends any to them (2026-12-26): a station a captain founded last
     * month would otherwise wake up with a different timetable. */
    var isWorks = function (p) { return !!(Eco.WORKS && Eco.WORKS[p.forceRole]); };
    var ports = (sys.ports || []).filter(function (p) {
      return p !== port && p.market && (isWorks(port) || !isWorks(p));
    });
    var pairs = [];
    ports.forEach(function (B) {
      /* HER OWN ORBITAL HALF FIRST (fixed 2026-11-03). Every local hop
       * scored the same, so with more ports over her world than
       * PORT_ROUTES_MAX the cut fell in sys.ports order - and her own
       * up-half, attached last, was the one cut: a surface station whose
       * shuttle did not run to her own Crawler (stations.test, "0 routes",
       * once stars stage 2 put four ports and a pad over Mirven II). The
       * pair is the station; it goes first, then the rest as before. */
      if (B.parentBody === port.parentBody) {
        /* ...and a sea terminal's own city likewise (attachSeaTerminals):
         * the ferry to the coast is the one route it must not lose. */
        var own = !!(port.playerStation && B.playerStation === port.playerStation) ||
                  !!(port.seaCityPort && port.seaCityPort === B.id);
        pairs.push({ b: B, local: true, score: own ? 2e9 : 1e9 });
        return;
      }
      var mOut = manifestFor(port, B, rng), mBack = manifestFor(B, port, rng);
      var score = 0, k;
      for (k = 0; k < mOut.length; k++) score += mOut[k].qty;
      for (k = 0; k < mBack.length; k++) score += mBack[k].qty;
      if (score >= 1) pairs.push({ b: B, local: false, score: score, out: mOut, back: mBack });
    });
    pairs.sort(function (x, y) { return y.score - x.score; });
    pairs = pairs.slice(0, PORT_ROUTES_MAX);
    var made = [];
    pairs.forEach(function (pr, i) {
      var A = port, B = pr.b;
      var out = pr.out || manifestFor(A, B, rng);
      var back = pr.back || manifestFor(B, A, rng);
      var cls = classifyRoute(out.concat(back), pr.local, A, B);
      var spec = SHIP_CLASSES[cls];
      var parent = commonParent(A, B, sys);
      var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
      var dist = pr.local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
                          : Math.sqrt(ra * ra + rb * rb);
      var cruise = Math.max(600, Math.min(2 * Math.sqrt(dist / spec.accel), 90 * 86400));
      var layover = (pr.local ? rng.range(0.15, 1.1) : rng.range(0.8, 4.0)) * 86400;
      var route = {
        id: pre + i,
        name: rng.pick(LINE_NAMES) + ' ' + rng.pick(HULL_NAMES),
        cls: cls, className: spec.label,
        size: spec.size * rng.range(0.8, 1.3),
        color: spec.color,
        from: A.id, to: B.id, parentId: parent.id,
        local: !!pr.local,
        cruise: cruise, layover: layover, period: 2 * (cruise + layover),
        t0: opensAt || 0,
        out: out, back: back,
        distance: dist
      };
      /* YOURS ONLY IF THE PORT IS (fixed 2026-11-20). This was written for
       * stations you found, and stamped every route `playerPort`. A dig the
       * world sinks, a companion moon's ports and a resort borrow it too,
       * and their NPC ships were being read as your own lines: never raided
       * (attachRaids), never held at a lonely pad (Sim.arrivalHold), never
       * an aggression target. A seized station keeps the flag, as it did. */
      if (port.playerStation) route.playerPort = port.id;
      else route.latePort = port.id;
      sizeForLoad(route, rng, true, pr.local ? 0.1 * 86400 : 0.5 * 86400);
      registerDeliveries(B, route.out, route.t0, route.cruise, route.period);
      registerDeliveries(A, route.back, route.t0, 2 * route.cruise + route.layover, route.period);
      sys.traffic.push(route);
      made.push(route);
    });
    /* Raided at the system's own odds, like the routes generation made
     * (your own station's lines are skipped there, as they always were). */
    made.forEach(function (r) { raidRoute(sys, r, sys.raidOdds); });
    sys._traffic = null; sys._ships = null;
    return made;
  }

  /* ---- what the local runs are carrying ----------------------------------
   * Astra: local traffic carries nothing, and the comms channel made it
   * audible — a ship announcing an empty hold between two docks over the
   * same world.
   *
   * The cause is in manifestFor, and it is not a bug: it pairs a surplus at
   * one end with a shortage at the other, and two ports above the SAME
   * world are two faces of one economy. They rarely complement each other,
   * so the matcher correctly finds nothing to move. The mistake was
   * concluding there is nothing to carry.
   *
   * WHAT A LOCAL RUN ACTUALLY IS IS A FEEDER. The orbital port is where the
   * system's cargo lands; the surface port is where it is going. The hold
   * is full of goods that are neither produced nor consumed at either end —
   * they are passing through. So the manifest is a share of what that end
   * RECEIVES FROM THE REST OF THE SYSTEM, which is a quantity the timetable
   * already knows because the interplanetary routes registered it minutes
   * ago.
   *
   * AND THE GOODS LEAVE THE PORT THEY CAME FROM. This is the whole reason
   * the change is safe, and it is why it was deferred twice as "it moves
   * prices". Every leg is registered TWICE — arriving at its destination
   * and departing its origin — so the system's total supply is exactly
   * what it was. What changes is the distribution across one world's two
   * docks, which is what a feeder does and the correct thing for prices to
   * reflect. Measured across forty systems, the median price moves by well
   * under a per cent and no port is emptied.
   *
   * THE TIMETABLE DOES NOT MOVE. Its own fork, run after the schedule is
   * built, and it touches only `out` and `back` — not a class, not a
   * cruise, not a period, not a t0. Same seed, same ships in the same
   * places at the same times; they are simply carrying something now. A
   * local run stays a shuttle even with three hundred tonnes aboard,
   * because reclassifying it would move the hull, which would move the
   * crossing time, which would move everything.
   *
   * The share is measured rather than chosen — see the suite: below about
   * a fifth, most local runs still fly empty because the trickle rounds
   * away; above about half, the orbital port is stripped of everything it
   * was sent. */
  var FEEDER_SHARE = 0.34;
  var FEEDER_MIN = 6;             // tonnes; below this it is not a cargo run
  var FEEDER_GOODS = 3;           // how many commodities one hold carries

  /* What this port is scheduled to receive from everywhere else, per cycle,
   * by commodity. Read off the deliveries the routes already registered
   * rather than recomputed, so the feeder cannot disagree with the traffic
   * it is feeding off. */
  function inboundByGood(port) {
    var by = {};
    var inb = port.market && port.market.inbound;
    for (var i = 0; inb && i < inb.length; i++) {
      if (!(inb[i].qty > 0)) continue;
      by[inb[i].cid] = (by[inb[i].cid] || 0) + inb[i].qty;
    }
    return by;
  }

  /* The share of `from`'s through-flow that this leg takes on to `to`.
   * Ranked by how much of it there is, and filtered to what the far end
   * can actually shelve — a tonne delivered to a port with no row for it
   * is a tonne that vanishes. */
  function feederManifest(from, to, rng) {
    var by = inboundByGood(from), out = [];
    for (var cid in by) {
      if (!to.market.rows[cid] || !from.market.rows[cid]) continue;
      var qty = by[cid] * FEEDER_SHARE * rng.range(0.8, 1.2);
      if (qty < FEEDER_MIN) continue;
      out.push({ cid: cid, qty: qty });
    }
    out.sort(function (x, y) { return y.qty - x.qty; });
    return out.slice(0, FEEDER_GOODS);
  }

  function fillLocalHolds(sys, tr, ports) {
    var fr = tr.fork('feedflow'), hf2 = tr.fork('feedhold');
    var byId = {};
    for (var i = 0; i < ports.length; i++) byId[ports[i].id] = ports[i];
    var routes = sys.traffic || [];
    for (var r = 0; r < routes.length; r++) {
      var route = routes[r];
      if (!route.local || route.feeder) continue;
      if ((route.out && route.out.length) || (route.back && route.back.length)) continue;
      var A = byId[route.from], B = byId[route.to];
      if (!A || !B || !A.market || !B.market) continue;

      var out = feederManifest(A, B, fr);
      var back = feederManifest(B, A, fr);
      if (!out.length && !back.length) continue;
      route.out = out;
      route.back = back;
      /* Sized for what she now carries, as every scheduled route is. */
      sizeForLoad(route, hf2, true, 0.1 * 86400);

      /* Arrives at the far end, and leaves this one. The departure is
       * registered at the moment the ship goes, which is t0 outbound and
       * t0 + cruise + layover on the way home — the same clock the arrival
       * is written against, so the two cannot drift apart. */
      registerDeliveries(B, out, route.t0, route.cruise, route.period, 'feed');
      registerDeliveries(A, negated(out), route.t0, 0, route.period, 'feed');
      registerDeliveries(A, back, route.t0, 2 * route.cruise + route.layover,
                         route.period, 'feed');
      registerDeliveries(B, negated(back), route.t0, route.cruise + route.layover,
                         route.period, 'feed');
    }
  }

  function negated(manifest) {
    return manifest.map(function (m) { return { cid: m.cid, qty: -m.qty }; });
  }

  /* ---- who is on the liner ------------------------------------------------
   * A liner has been in the traffic model since the classifier learned the
   * word, and it has never carried a single person: classifyRoute picks the
   * hull because the run is light and touches a settled world, and then the
   * ship flies whatever freight the manifest said. The silhouette was
   * right and the fiction underneath it was a freighter.
   *
   * So a liner gets SOULS as well as a manifest — people are not a
   * commodity and must never become one, because a commodity has a price,
   * a shelf and a market row, and the moment passengers have those the
   * player can buy them. They are a count on the route, read by the comms
   * channel and by anything that scans a hold, and they touch no price
   * anywhere.
   *
   * Its own fork, after the schedule: the hull, the timetable and every
   * existing seed's traffic are bit-for-bit what they were. */
  var SOULS_PER_SIZE = 1400;      // a liner's size is its hull in the model

  function fillLinerSeats(sys, tr) {
    var lr = tr.fork('liner');
    var routes = sys.traffic || [];
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i];
      if (r.cls !== 'liner' || r.souls) continue;
      /* Scaled off the hull that is actually drawn, so a big liner is
       * visibly a big liner rather than a number nobody can check. */
      r.souls = Math.max(12, Math.round(r.size * SOULS_PER_SIZE * lr.range(0.6, 1.4)));
    }
  }

  /* ---- heavies -----------------------------------------------------------
   * Astra: "there are not enough big ships floating near space ports."
   *
   * Measured before changing anything, across 12 systems and 3,000
   * port-samples: 0.39 large ships within 60 km of a port at any moment
   * against 3.84 small ones. The scheduled routes are ranked by trade
   * score and the feeders are all shuttles, so the fleet came out ten to
   * one in favour of things you can barely see.
   *
   * Same three properties the feeders have, for the same reasons: their own
   * fork AFTER everything else so no existing route in any existing seed
   * moves; no manifests, because a heavy that moved cargo would change
   * every price in the game and this is a traffic change; and layovers
   * measured in DAYS rather than hours, which is what puts them alongside
   * a station when you happen to fly past.
   *
   * THEY DO NOT TAKE A BERTH. `outboard` says so, and Sim.berthOccupants
   * honours it. A bulk carrier at anchor is not in the shed - it is lying
   * off the station with lighters working it, which is both what the art
   * shows and the only version of this that does not quietly make every
   * large bay in the galaxy permanently occupied. The docking queue the
   * player competes in is exactly as it was.
   */
  var HEAVY_CLASSES = ['bulk', 'freighter', 'tanker', 'liner'];
  var HEAVIES_PER_PORT = 3;

  function buildHeavies(sys, tr, ports) {
    var hr = tr.fork('heavy');
    if (ports.length < 2) return;
    var n = 0;
    for (var i = 0; i < ports.length; i++) {
      var A = ports[i];
      /* A heavy goes where a heavy would go: the biggest dock it can reach
       * that is not this one. Ports are not ranked here beyond "somewhere
       * else in the system", because the point is the silhouette on the
       * apron rather than a trade nobody can see. */
      for (var k = 0; k < HEAVIES_PER_PORT; k++) {
        var B = ports[(i + 1 + hr.int(0, ports.length - 2)) % ports.length];
        if (B === A) continue;
        var parent = commonParent(A, B, sys);
        var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
        var dist = (A.parentBody === B.parentBody)
          ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
          : Math.sqrt(ra * ra + rb * rb);
        var cls = hr.pick(HEAVY_CLASSES);
        var spec = SHIP_CLASSES[cls];
        var cruise = 2 * Math.sqrt(dist / spec.accel);
        cruise = Math.max(900, Math.min(cruise, 90 * 86400));
        /* Long enough to be there when you arrive. A day and a half at the
         * short end; five days at the long end, which for the biggest hulls
         * is a realistic turnaround and, more to the point, means a port
         * you saw a carrier at yesterday probably still has it. */
        var layover = hr.range(1.5, 5.0) * 86400;
        var period = 2 * (cruise + layover);
        sys.traffic.push({
          id: 'h' + n, name: hr.pick(LINE_NAMES) + ' ' + hr.pick(HULL_NAMES),
          cls: cls, className: spec.label,
          size: spec.size * hr.range(0.85, 1.25),
          color: spec.color,
          from: A.id, to: B.id, parentId: parent.id,
          local: A.parentBody === B.parentBody,
          heavy: true, outboard: true,
          cruise: cruise, layover: layover, period: period,
          t0: hr.range(0, period),
          out: [], back: [],
          distance: dist
        });
        n++;
      }
    }
  }

  /* ---- feeders -----------------------------------------------------------
   * Short-haul small craft, and the reason they exist is a measurement: with
   * the scheduled routes alone a port's five SMALL berths were occupied at
   * once 0.00% of the time across 287 ports and 57,400 samples, while the one
   * large bay was busy 31%. So a freighter had to queue and a courier never
   * did — which made the whole docking queue invisible to half the fleet.
   *
   * Real ports are not quiet at the small end. The scheduled interplanetary
   * runs are the visible traffic; underneath them sits a constant churn of
   * local craft that dock for an hour and go. That is what this is.
   *
   * THREE properties matter and each is deliberate:
   *   - built in their OWN fork, AFTER the scheduled routes, so every
   *     existing route in every existing seed is bit-for-bit unchanged and
   *     only the new small craft appear;
   *   - short layovers, so a berth they take comes back in minutes rather
   *     than the 12 hours an interplanetary layover implies — a queue you
   *     can actually choose to wait out;
   *   - no manifests REGISTERED. A feeder that added cargo to the market
   *     would change every price in the game, and this is a traffic change,
   *     not an economic one.
   *
   * That third point held for the traffic and stopped holding for the
   * COMMS CHANNEL, which reads a ship's manifest out loud. Twelve shuttles
   * a pair announcing an empty hold is the sim telling on itself, and it
   * is not even true: the scheduled local run between those same two docks
   * is carrying the body's trans-shipment (see fillLocalHolds), and these
   * are the small craft flying it. A feeder's hold is therefore a SHARE of
   * that run's, divided by how many of them there are — the same commerce,
   * counted once, registered once, and now visible from the cockpit.
   *
   * Nothing is registered here, and nothing needs to be: the tonnage is
   * already in the market's books under the scheduled route. Registering
   * it again would be double-counting, and doing it 3,336 times across
   * forty systems would put a thousand extra terms into a price query that
   * runs every frame.
   */
  var FEEDERS_PER_PAIR = 12;

  /* The scheduled run between these two docks, if the timetable kept one —
   * the flow a feeder is a twelfth of. Matched on the pair in either
   * direction, and `outbound` says which way round this feeder's own out
   * leg sits relative to it. */
  function scheduledLocal(sys, A, B) {
    var t = sys.traffic || [];
    for (var i = 0; i < t.length; i++) {
      var r = t[i];
      if (!r.local || r.feeder || r.outboard) continue;
      if (r.from === A.id && r.to === B.id) return { route: r, forward: true };
      if (r.from === B.id && r.to === A.id) return { route: r, forward: false };
    }
    return null;
  }

  function shareOf(manifest, n, rng) {
    var out = [];
    for (var i = 0; manifest && i < manifest.length; i++) {
      var q = manifest[i].qty / n * rng.range(0.7, 1.3);
      if (q < 1) continue;
      out.push({ cid: manifest[i].cid, qty: q });
    }
    return out;
  }

  function buildFeeders(sys, tr, ports) {
    var fr = tr.fork('feeder');
    /* A SECOND FORK FOR THE HOLDS, and it is not fussiness. The jitter on
     * a feeder's share is drawn inside the same loop that draws its
     * departure time, so taking it from `fr` would shift every subsequent
     * feeder's schedule and re-time small-craft traffic in every existing
     * seed. Its own stream leaves `fr` bit-for-bit as it was: the same
     * shuttles, at the same minutes, now with something aboard. */
    var sr = tr.fork('feedshare'), hf3 = tr.fork('feederhold');
    var locals = [];
    var i, j;
    for (i = 0; i < ports.length; i++) {
      for (j = i + 1; j < ports.length; j++) {
        if (ports[i].parentBody !== ports[j].parentBody) continue;
        locals.push([ports[i], ports[j]]);
      }
    }
    /* A port with no sibling above the same world still gets local movement —
       tenders working between the port and the body it orbits. Without this
       the lone station in a system stayed as empty as before. */
    if (!locals.length) {
      for (i = 0; i < ports.length; i++) {
        for (j = 0; j < ports.length; j++) {
          if (i === j) continue;
          locals.push([ports[i], ports[j]]);
          break;
        }
      }
    }
    var n = 0;
    for (var p = 0; p < locals.length; p++) {
      var A = locals[p][0], B = locals[p][1];
      var parent = commonParent(A, B, sys);
      var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
      var dist = Math.max(Math.abs(ra - rb), (ra + rb) * 0.2);
      var sched = scheduledLocal(sys, A, B);
      var flowOut = sched ? (sched.forward ? sched.route.out : sched.route.back) : null;
      var flowBack = sched ? (sched.forward ? sched.route.back : sched.route.out) : null;
      for (var k = 0; k < FEEDERS_PER_PAIR; k++) {
        var spec = SHIP_CLASSES.shuttle;
        var cruise = Math.max(240, Math.min(2 * Math.sqrt(dist / spec.accel), 6 * 3600));
        var layover = fr.range(0.02, 0.10) * 86400;      // 30 min to 2.4 hr
        var period = 2 * (cruise + layover);
        sys.traffic.push({
          id: 'f' + n, name: fr.pick(LINE_NAMES) + ' ' + fr.pick(HULL_NAMES),
          cls: 'shuttle', className: spec.label,
          size: spec.size * fr.range(0.85, 1.15),
          color: spec.color,
          from: A.id, to: B.id, parentId: parent.id,
          local: true, feeder: true,
          cruise: cruise, layover: layover, period: period,
          t0: fr.range(0, period),
          out: shareOf(flowOut, FEEDERS_PER_PAIR, sr),
          back: shareOf(flowBack, FEEDERS_PER_PAIR, sr),
          distance: dist
        });
        /* Sized for her share (HALF-FULL HOLDS). Her timetable is not
         * touched: nothing she carries is registered with a market. */
        sizeForLoad(sys.traffic[sys.traffic.length - 1], hf3, false);
        n++;
      }
    }
  }

  /* ---- feeders between a planet and her moons (2026-11-01) --------------
   * Astra: "increase the number of civilian ships that we might come
   * across that don't want to shoot at us."
   *
   * Measured first (tools/measure-encounters.cjs, 6 seeds, 93 systems): a
   * port that shares her world with another had a ship within 3,000 km
   * (Sim.WAKE_RANGE) 79% of the time; a port ALONE over her world, 44% of
   * all ports, was empty 96% of the time. buildFeeders only runs feeders
   * between two docks above the same body, and its fallback for a lonely
   * station fires only when the WHOLE system has no such pair, so a moon
   * station with a sister station over the planet below got nothing.
   *
   * 57% of those lonely ports do have a neighbour in the same planet-and-
   * moons family, a median million km off: a run the size of a local hop,
   * not an interplanetary one. This flies feeders between them, built
   * exactly as buildFeeders builds its own: shuttles (unarmed, so nobody
   * here shoots at anybody), carrying a share of the scheduled run if the
   * timetable keeps one, and registered with no market, so not one price
   * moves. Its own forks, after everything else, so every existing route
   * keeps every draw it had. The ports alone round a planet with no
   * neighbour at all (the other 43%) are left for a later pass. */
  var FAMILY_FEEDERS = 12;
  function planetFamily(body) {
    var b = body;
    /* Stops at a barycentre as it does at a star (2026-11-03): a world
     * circling a binary pair is its own family head, not a member of the
     * pair's. */
    while (b && b.parentBody && b.kind !== 'planet' && b.parentBody.kind !== 'star' &&
           b.parentBody.kind !== 'barycentre') b = b.parentBody;
    return b;
  }
  function scheduledBetween(sys, A, B) {
    var t = sys.traffic || [];
    for (var i = 0; i < t.length; i++) {
      var r = t[i];
      if (r.feeder || r.heavy || r.outboard) continue;
      if (r.from === A.id && r.to === B.id) return { route: r, forward: true };
      if (r.from === B.id && r.to === A.id) return { route: r, forward: false };
    }
    return null;
  }
  function buildFamilyFeeders(sys, tr, ports) {
    var fr = tr.fork('familyfeeder'), sr = tr.fork('familyshare'), hf = tr.fork('familyhold');
    var mr = tr.fork('familyflow');
    var pairs = [], seen = {};
    ports.forEach(function (A) {
      if (!A.parentBody || !A.market) return;
      var lone = !ports.some(function (q) { return q !== A && q.parentBody === A.parentBody; });
      if (!lone) return;
      var fam = planetFamily(A.parentBody);
      var B = null, bd = Infinity;
      ports.forEach(function (q) {
        if (q === A || !q.market || planetFamily(q.parentBody) !== fam) return;
        var parent = commonParent(A, q, sys);
        var d = Math.abs(radiusAbout(A, parent, sys) - radiusAbout(q, parent, sys)) +
                Math.min(radiusAbout(A, parent, sys), radiusAbout(q, parent, sys)) * 0.2;
        if (d < bd) { bd = d; B = q; }
      });
      if (!B) return;
      var key = A.id < B.id ? A.id + '|' + B.id : B.id + '|' + A.id;
      if (seen[key]) return;
      seen[key] = true;
      pairs.push([A, B]);
    });
    var n = 0;
    pairs.forEach(function (pr) {
      var A = pr[0], B = pr[1];
      var parent = commonParent(A, B, sys);
      var ra = radiusAbout(A, parent, sys), rb = radiusAbout(B, parent, sys);
      var dist = Math.max(Math.abs(ra - rb), (ra + rb) * 0.2);
      var sched = scheduledBetween(sys, A, B);
      var flowOut = sched ? (sched.forward ? sched.route.out : sched.route.back) : null;
      var flowBack = sched ? (sched.forward ? sched.route.back : sched.route.out) : null;
      /* No scheduled run between them: the flow a local run would carry
       * (feederManifest, what lands at one end that the other trades), as
       * fillLocalHolds reads it, but NOT registered: like every feeder,
       * these are the trade made visible, not more of it. Without this a
       * share of the new feeders flew empty, against Astra's rule that
       * ships mostly travel full (economy.test caught it). */
      if (!sched) {
        flowOut = feederManifest(A, B, mr).map(function (m) { return { cid: m.cid, qty: m.qty * FAMILY_FEEDERS }; });
        flowBack = feederManifest(B, A, mr).map(function (m) { return { cid: m.cid, qty: m.qty * FAMILY_FEEDERS }; });
      }
      for (var k = 0; k < FAMILY_FEEDERS; k++) {
        var spec = SHIP_CLASSES.shuttle;
        var cruise = Math.max(240, Math.min(2 * Math.sqrt(dist / spec.accel), 6 * 3600));
        var layover = fr.range(0.02, 0.10) * 86400;
        var period = 2 * (cruise + layover);
        sys.traffic.push({
          id: 'ff' + n, name: fr.pick(LINE_NAMES) + ' ' + fr.pick(HULL_NAMES),
          cls: 'shuttle', className: spec.label,
          size: spec.size * fr.range(0.85, 1.15),
          color: spec.color,
          from: A.id, to: B.id, parentId: parent.id,
          local: true, feeder: true, family: true,
          cruise: cruise, layover: layover, period: period,
          t0: fr.range(0, period),
          out: shareOf(flowOut, FAMILY_FEEDERS, sr),
          back: shareOf(flowBack, FAMILY_FEEDERS, sr),
          distance: dist
        });
        sizeForLoad(sys.traffic[sys.traffic.length - 1], hf, false);
        n++;
      }
    });
  }

  function registerDeliveries(port, manifest, t0, offset, period, via) {
    for (var i = 0; i < manifest.length; i++) {
      var m = manifest[i];
      if (!port.market.rows[m.cid]) continue;
      port.market.inbound.push({
        cid: m.cid, qty: m.qty, t0: t0, cruise: offset, period: period, via: via
      });
    }
  }

  /* Orbital radius of `body` measured about `ancestor` — one hop for a
   * station about its planet, the planet's own orbit when the two ports are
   * around different worlds. */
  /* ---- what fuel costs where ---------------------------------------------
   * Hydrogen is skimmed from gas and ice giants and carried everywhere
   * else, so its price should be the price of the haul. Every port still
   * SELLS it — that guarantee is in economy.js and it is a gameplay
   * promise, not a physical one — but a port a long way from any giant
   * pays for every tonne to be brought in, and passes that on.
   *
   * Distance is measured as the difference in orbital radius about the
   * star, not as a distance at some instant: it is a structural fact about
   * where a port sits, and a structural factor must not depend on t. A
   * port ORBITING a giant reads zero and gets the refinery price.
   *
   * The consequence is the interesting part, and it was not designed in —
   * it falls out. A rich mining world far from any giant charges more for
   * its ores AND pays more for its fuel, so its real margin can be worse
   * than a poorer world sitting next to a refinery. "Expensive wares" and
   * "profitable to work" stop being the same statement, which is exactly
   * the sort of thing a trade game should make you learn by flying. */
  var FUEL_HAUL_PER_AU = 0.055;   // fraction added to the structural price
  var FUEL_HAUL_CAP = 0.85;       // never more than this over the refinery
  var FUEL_NO_GIANT = 0.95;       // a system with nothing to skim imports it

  function priceFuelByHaulage(sys) {
    var ports = sys.ports || [];
    if (!ports.length) return;

    var giants = sys.bodies.filter(function (b) {
      return b.type === 'gasGiant' || b.type === 'iceGiant';
    });

    for (var i = 0; i < ports.length; i++) {
      var row = ports[i].market && ports[i].market.rows[Eco.FUEL_ID];
      if (!row) continue;

      var haul;
      if (!giants.length) {
        haul = FUEL_NO_GIANT;      // nothing in this system to skim
      } else {
        var here = radiusAbout(ports[i], sys.root, sys);
        var best = Infinity;
        for (var g = 0; g < giants.length; g++) {
          /* A port whose host IS the giant has hauled it nowhere. */
          var anc = ports[i].parentBody;
          if (anc === giants[g]) { best = 0; break; }
          var there = giants[g].orbit ? giants[g].orbit.a : here;
          best = Math.min(best, Math.abs(here - there));
        }
        var au = best / AU;
        haul = Math.min(FUEL_HAUL_CAP, au * FUEL_HAUL_PER_AU);
      }
      row.local *= 1 + haul;
      row.haul = Math.round(haul * 100) / 100;   // for the market screen
    }
  }

  function radiusAbout(body, ancestor, sys) {
    var p = body;
    while (p && p.parentBody !== ancestor) p = p.parentBody;
    if (!p) p = body;
    // A pad sits on the ground, so its "orbital radius" about its own world
    // is that world's radius — which is exactly the distance a shuttle from
    // the orbital port has to cover to reach it.
    if (p.surface) return p.parentBody ? p.parentBody.radius : 1;
    return p.orbit ? p.orbit.a : (body.orbit ? body.orbit.a : 1);
  }

  /* Flatten the tree, compute gravitational parameters, and index by id.
   *
   * BARYCENTRES (2026-11-03, stars plan stage 1 — claude/stars-and-systems-
   * plan.md §1-2). A close binary's root is the pair's centre of mass, a
   * `kind: 'barycentre'` body: no radius, nothing to see, nothing to land
   * on. Its `mass` is the sum of what orbits it, so a planet circling the
   * pair gets the pair's mu from the ordinary (parent + self) rule; its
   * stars ride override orbits (`orbit.mu`, see Sim.orbitMu). It goes in
   * byId — bodyState walks parents through it — and in sys.barycentres,
   * but NOT in sys.bodies: every list the game draws, cycles, targets,
   * charts or integrates is built off sys.bodies, and a massless point
   * with radius 0 belongs in none of them. Keeping it out at the source is
   * one rule instead of a filter at every one of those loops. Nothing
   * generates one yet; every system today has a star at its root and
   * comes out of here exactly as it did.
   *
   * sys.stars: the system's real stars, in tree order. [sys.root] today. */
  function finalize(sys) {
    var bodies = [], barycentres = [];
    function heldMass(b) {
      var m = 0;
      for (var i = 0; i < b.children.length; i++) {
        var c = b.children[i];
        if (c.kind === 'star') m += c.mass;
        else if (c.kind === 'barycentre') m += c.mass > 0 ? c.mass : heldMass(c);
      }
      return m;
    }
    (function walk(b, depth, parent) {
      b.depth = depth;
      b.parentBody = parent || null;
      if (b.kind === 'barycentre') {
        if (!(b.mass > 0)) b.mass = heldMass(b);
        b.radius = 0;
      }
      b.mu = V.G * b.mass;
      if (b.orbit) {
        b.orbit.period = K.period(b.orbit.a, b.orbit.mu != null ? b.orbit.mu
                                             : (parent ? parent.mu : 0) + b.mu);
      }
      (b.kind === 'barycentre' ? barycentres : bodies).push(b);
      for (var i = 0; i < b.children.length; i++) walk(b.children[i], depth + 1, b);
    })(sys.root, 0, null);

    sys.bodies = bodies;
    sys.barycentres = barycentres;
    sys.stars = bodies.filter(function (b) { return b.kind === 'star'; });
    sys.byId = {};
    for (var i = 0; i < bodies.length; i++) sys.byId[bodies[i].id] = bodies[i];
    for (var q = 0; q < barycentres.length; q++) {
      var bc = barycentres[q];
      sys.byId[bc.id] = bc;
      /* The pair's separation, a_A + a_B, which Sim.frameBody measures
       * "far from the pair" in. Off the two heaviest things on it. */
      /* Not a distant companion: she circles the whole system, not the pair. */
      var held = bc.children.filter(function (c) { return (c.kind === 'star' || c.kind === 'barycentre') && !c.distant; })
        .sort(function (x, y) { return y.mass - x.mass; });
      bc.separation = held.slice(0, 2).reduce(function (a, c) { return a + (c.orbit ? c.orbit.a : 0); }, 0);
    }

    /* Only bodies that meaningfully bend a trajectory go in the gravity loop.
     * Skipping station-scale masses costs nothing physically (their pull is
     * ~1e-20 of a planet's) and keeps the integrator cheap. A barycentre is
     * already out (it is not in `bodies`); said again here because it is
     * the one place where letting it in would be wrong rather than untidy —
     * its stars already pull, and the pair would pull twice. */
    sys.gravBodies = bodies.filter(function (b) { return b.mass > 1e18 && b.kind !== 'barycentre'; });
    /* What Sim.acceleration blends (stars stage 3): the close pair the
     * planets circle as one point, and a distant companion they ignore. */
    sys.pairBary = (sys.root && sys.root.kind === 'barycentre') ? sys.root : null;
    sys.companion = sys.stars.filter(function (s) { return s.distant; })[0] || null;
    // Landing pads, indexed once: the flight loop asks "am I over a pad"
    // every physics substep and should not walk the whole system to find out.
    sys.pads = bodies.filter(function (b) { return !!b.surface; });
    sys._cache = { t: NaN, pos: {}, vel: {} };
    return sys;
  }

  /* The gravitational parameter a star on a barycentric orbit needs
   * (stars plan §2): A at r_A = r·M_B/M from the centre feels G·M_B/r², and
   * in r_A that is mu = G·M_B³/M². Kept here beside finalize so stage 2's
   * generator and the suite's hand-built pair use the one formula. */
  function barycentricMu(mSelf, mOther) {
    var M = mSelf + mOther;
    return V.G * mOther * mOther * mOther / (M * M);
  }

  /* Stable, comparable snapshot of a system's static definition — used by the
   * tests to prove two seeds produce identical universes. */
  function describe(sys) {
    return sys.bodies.map(function (b) {
      return {
        id: b.id, name: b.name, kind: b.kind, type: b.type,
        mass: b.mass, radius: b.radius,
        orbit: b.orbit ? {
          parent: b.orbit.parent, a: b.orbit.a, e: b.orbit.e,
          inc: b.orbit.inc, lan: b.orbit.lan, argp: b.orbit.argp, m0: b.orbit.m0
        } : null
      };
    });
  }

  var Gen = {
    AU: AU, M_SUN: M_SUN, M_EARTH: M_EARTH, R_SUN: R_SUN, DEG: DEG,
    PLANET_TYPES: PLANET_TYPES,
    /* Exported for the wiki (lore.js, 2026-11-13), which describes a world
     * type by what its air actually does and a star by what class it is.
     * Read-only reference: nothing in the generator changes because these
     * two names are now visible from outside it. */
    STAR_CLASSES: STAR_CLASSES,
    EXOTIC_KINDS: EXOTIC_KINDS, EXOTIC_ORDER: EXOTIC_ORDER, EXOTIC_SHARE: EXOTIC_SHARE, EXOTIC_TAG: EXOTIC_TAG,
    MAGNETAR_NOTE: MAGNETAR_NOTE,
    VARIANTS: VARIANTS, VARIANT_NOTES: VARIANT_NOTES, variantFor: variantFor, stampVariant: stampVariant, setVariants: setVariants,
    exoticKind: exoticKind, exoticSeed: exoticSeed, metallicityOf: metallicityOf,
    FEH_BIAS: FEH_BIAS, FEH_SIGMA: FEH_SIGMA,
    ATMOSPHERES: ATMOSPHERES,
    SHIP_CLASSES: SHIP_CLASSES, CLASS_HOLD: CLASS_HOLD, HOLD_FILL: HOLD_FILL, holdCapacity: holdCapacity,
    PATROL_CLASSES: PATROL_CLASSES, HEAVY_SPEC: HEAVY_SPEC,
    OUTLAW: OUTLAW,
    SHIP_SPEC: SHIP_SPEC,
    LIFT_MARGIN: LIFT_MARGIN,
    MAX_SURFACE_G: MAX_SURFACE_G,
    ladenMass: ladenMass,
    surfaceGravity: surfaceGravity,
    buildRotations: buildRotations,
    makeSurfacePort: makeSurfacePort,
    placeInland: placeInland, footprintDry: footprintDry, INLAND_FOOT: INLAND_FOOT,
    qOfLatLon: qOfLatLon, inlandFootKm: inlandFootKm,
    buildFactions: buildFactions,
    FACTION_STEM: FACTION_STEM,
    PIRATE_STEM: PIRATE_STEM,
    PIRATE_NAMES: PIRATE_NAMES, SYNDICATE_FLAGSHIP_NAMES: SYNDICATE_FLAGSHIP_NAMES,
    HEAVY_NAMES: HEAVY_NAMES, pirateRange: pirateRange,
    LINE_NAMES: LINE_NAMES, HULL_NAMES: HULL_NAMES,
    buildLanes: buildLanes, buildWorkers: buildWorkers, WORKER_CLASS: WORKER_CLASS,
    LANE_BUSY: LANE_BUSY, LANE_GAP_BUSY_KM: LANE_GAP_BUSY_KM, LANE_GAP_THIN_KM: LANE_GAP_THIN_KM,
    MINOR_STEM: MINOR_STEM,
    FACTION_COLORS: FACTION_COLORS,
    makeName: makeName,
    makeFactionName: makeFactionName,
    buildGovernment: buildGovernment,
    /* Exported for holdings.js, which recomputes a system's crime score
     * from its EFFECTIVE corruption and violence. One formula, or cleaning
     * a system up would move one number and not the other. */
    permissivity: permissivity,
    GOVERNMENTS: GOVERNMENTS,
    GOVERNMENT_BY_ID: GOVERNMENT_BY_ID,
    /* Exported so render.js can build the shaft mesh to the SAME depth the
     * simulation berths ships at. Duplicating the number would mean a
     * hangar drawn somewhere the ship does not actually stop. */
    SHALLOW_DEPTH: SHALLOW_DEPTH,
    bayGeometry: bayGeometry,
    stampLiveries: stampLiveries,
    STATION_MIN: STATION_MIN,
    leastRadius: leastRadius,
    /* A port model's geometry arrived after something here had already
     * asked about its doors (PortGeo's async path). Forget what was
     * worked out without it. */
    forgetPortModel: function (id) {
      Object.keys(ENTRY_CACHE).forEach(function (k) {
        if (k.indexOf(id + '#') === 0) delete ENTRY_CACHE[k];
      });
    },
    /* The shed's own default table, exported so a test can pin the
     * BEHAVIOUR — an unmodelled bay falls back to the shared table — rather
     * than pinning the numbers in it, which are tuned and will move again. */
    shaftBay: shaftBay,
    stationBay: stationBay,
    seaBay: seaBay, seaPad: seaPad, seaLayout: seaLayout, isSeaPlatform: isSeaPlatform,
    seaCityPort: seaCityPort, SEA_TERM_MAX_KM: SEA_TERM_MAX_KM,
    seaCity: seaCity, SEA_CITY: { km: SEA_CITY_KM, r: SEA_CITY_R, quay: SEA_CITY_QUAY, padZ: SEA_CITY_PAD_Z },
    makeSeaPlatforms: makeSeaPlatforms, SEA_DECK_KM: SEA_DECK_KM, SEA_PADS: SEA_PADS, seaLarge: seaLarge, seaNear: seaNear,
    berthOffset: berthOffset,
    tableBerthOffset: tableBerthOffset,
    modelledBerths: modelledBerths,
    berthApertures: berthApertures,
    berthRoute: berthRoute,
    berthDoorRoute: berthDoorRoute,
    controlFor: controlFor, CONTROL_RANGE: CONTROL_RANGE,
    BERTH_COUNT: BERTH_COUNT,
    UNDERGROUND_DEPTH: UNDERGROUND_DEPTH,
    UNDERGROUND_TUNNEL: UNDERGROUND_TUNNEL,
    COLLAR_HEIGHT: COLLAR_HEIGHT,
    buildPatrols: buildPatrols,
    buildContraband: buildContraband,
    generateSystem: generateSystem,
    interstellarSystem: interstellarSystem,
    barycentricMu: barycentricMu,
    /* The warm chain's spacing floor and warmth bands, for
     * test/habitable.test.js to hold the generator to its own numbers. */
    chainRatioMin: chainRatioMin,
    HZ_WARM: HZ_WARM, HZ_COOL: HZ_COOL,
    NAVY_MIN_DEV: NAVY_MIN_DEV, CAPITAL_MIN_DEV: CAPITAL_MIN_DEV, FLAGSHIP_MIN_CRIME: FLAGSHIP_MIN_CRIME,
    starPreview: starPreview,
    finalize: finalize,
    describe: describe,
    hillRadius: hillRadius,
    LINK_BUOY: LINK_BUOY, mainPort: mainPort, attachLinkBuoy: attachLinkBuoy,
    radiusFromMass: radiusFromMass,
    buildEconomy: buildEconomy,
    buildTraffic: buildTraffic,
    raidOdds: raidOdds, attachRaids: attachRaids,
    attachRendezvous: attachRendezvous, MEET_CLASS: MEET_CLASS, MEET_APART: MEET_APART,
    attachPort: attachPort, addPortRoutes: addPortRoutes, dressPort: dressPort,
    commonParent: commonParent,
    radiusAbout: radiusAbout,
    atmosphereComposition: atmosphereComposition,
    buildFlavor: buildFlavor, lifeNote: lifeNote, cultureNote: cultureNote,
    systemNote: systemNote
  };

  global.Gen = Gen;
  if (typeof module !== 'undefined' && module.exports) module.exports = Gen;
})(typeof window !== 'undefined' ? window : globalThis);
