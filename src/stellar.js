/* stellar.js — what a star does besides shine (2026-12-16).
 *
 * Astra: "integrate the solar convective stuff, add more 'industry useful'
 * stars than would typically exist in a galaxy. We still need magnetars and
 * we either need UV-C/B and UV-A/Blue light filters, and hard X-ray/gamma
 * ray filter. ... the magnetic protruberances are not chaotic enough, there
 * should be more snapping of lines of flux, with the corresponding particle
 * storm. Being in the path of it is not advised, even with shielding."
 *
 * ONE CHAIN, NOT FOUR FEATURES. Convection, spots, prominences, flares and
 * storms are one mechanism seen at four distances, and building them as one
 * is what keeps them from disagreeing:
 *
 *   convection  The outer layer of a cool star boils. How deep that layer
 *               goes is set by the star's mass: a red dwarf under ~0.35 suns
 *               boils all the way through, the Sun's top 29%, an F star a
 *               skin, an A star essentially none.
 *   dynamo      Boiling, turning plasma makes field. How hard is measured by
 *               the Rossby number, rotation period over the convective
 *               turnover time (Wright et al. 2011). Below Ro 0.13 a star is
 *               SATURATED: its X-ray output is a thousandth of its light, and
 *               spinning it faster does nothing more.
 *   loops       That field breaks the surface as loops - the prominences.
 *               They rise, twist, writhe, and either sink back or SNAP:
 *               reconnection, the field line breaking and rejoining lower.
 *   snap        A snap is a flare (light, at once) and, when it is big enough
 *               to open the field above it, a coronal mass ejection: a cone
 *               of plasma and the particle storm it drives, moving out at
 *               hundreds to thousands of km/s. A snap near another loop can
 *               snap it too, so on an active star they come in avalanches.
 *
 * A star with no convection has no dynamo and no loops worth the name; a
 * fully convective one is a flare star. So the one number Astra asked to be
 * integrated - convection - is the number everything here hangs off.
 *
 * THREE STARS THAT ARE NOT ON THE MAIN SEQUENCE (generate.js EXOTIC, placed by
 * galaxy.js in the frontier):
 *
 *   magnetar    A neutron star with a field of 10^14-10^15 gauss. No
 *               convection: its activity is the field itself decaying,
 *               cracking the crust ("starquakes") and snapping the twisted
 *               magnetosphere. Persistent hard X-rays and gamma, bursts many
 *               times a day, a giant flare now and then, and storms at a good
 *               fraction of light speed.
 *   whitedwarf  A dead core the size of a planet. Hot ones are ultraviolet
 *               lamps; there is no dynamo to speak of.
 *   bluegiant   A young B star: no convective envelope, a wind instead, and
 *               light that is mostly ultraviolet and blue.
 *
 * WHAT IT COSTS THE PLAYER, by band (Sim.updateRadiation applies it):
 *
 *   glare   blue + UV-A. Visual only: the canopy whites out near a bright or
 *           hot star. The UV-A/blue filter darkens to amber and takes it out.
 *   uv      UV-B + UV-C, the burning end, through the canopy and the ports.
 *           A crew dose. The UV-C/B filter stops it.
 *   hard    hard X-ray and gamma, through the hull. A crew dose. The hard
 *           X-ray/gamma filter, a high-Z laminate round the crew spaces, cuts
 *           most of it; nothing cuts all of it.
 *   storm   particles. A charged-particle flux is the one thing an energy
 *           shield is actually good against, so it takes the storm - and
 *           drains doing it - but a fifth always gets through as secondary
 *           radiation, and that fifth knocks out systems and doses the crew.
 *
 * TUNED SO ORDINARY PLAY NEVER NOTICES (PLAN.md, "Radiation as its own
 * system"): a sun-like star at 1 AU is background. What bites is closing on
 * a star (scooping), the habitable zone of a saturated red dwarf, and the
 * three frontier stars. Measured with tools/measure-stellar.cjs (doctrine 6).
 *
 * PURE. Every answer is a function of the star, the system's seed and the
 * time. Events are hashed off time buckets (the storm cells in gl.js and the
 * corruption half-life in combat.js are the same idiom), so a storm you fly
 * back to is the same storm, and no draw on any generator stream is taken:
 * not one existing system moves.
 */
(function (global) {
  'use strict';

  var V = global.V || (typeof require !== 'undefined' ? require('./vec3.js') : null);
  var RNG = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);

  var AU_KM = 1.495978707e8;
  var R_SUN = 696340;
  var M_SUN = 1.98892e30;
  var C_KMS = 299792.458;
  var TAU = Math.PI * 2;
  var DAY = 86400;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* FNV-1a to [0, 1). The same function survey.js and systems.js use, so a
   * hashed fact here is reproducible by eye from any of them. */
  function h01(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 0) / 4294967296;
  }

  /* ---- the light: how much of it falls in each band --------------------
   * Planck's law integrated over each band and divided by sigma T^4 / pi,
   * so the fractions are of the star's whole output. Simpson's rule on a
   * fine grid, cached per 50 K: it runs once per star class, never per
   * frame. A real photosphere has less far-UV than a blackbody (absorption
   * lines eat it); a chromosphere puts some back. Active stars get the
   * chromospheric term below; the blackbody is left honest. */
  var H_PLANCK = 6.62607015e-34, C_MS = 2.99792458e8, K_B = 1.380649e-23, SIGMA = 5.670374419e-8;
  var BANDS_NM = { uvc: [100, 280], uvb: [280, 315], uva: [315, 400], blue: [400, 500] };
  var bandCache = {};
  function planckFrac(T, lo, hi) {
    var n = 120, h = (hi - lo) / n, sum = 0;
    for (var i = 0; i <= n; i++) {
      var lam = (lo + i * h) * 1e-9;
      var x = H_PLANCK * C_MS / (lam * K_B * T);
      var B = x > 700 ? 0 : (2 * H_PLANCK * C_MS * C_MS) / (Math.pow(lam, 5) * (Math.exp(x) - 1));
      sum += B * (i === 0 || i === n ? 1 : (i % 2 ? 4 : 2));
    }
    var integral = sum * h * 1e-9 / 3;              // W m^-2 sr^-1
    return integral * Math.PI / (SIGMA * Math.pow(T, 4));
  }
  function bandFractions(T) {
    var key = Math.round(clamp(T, 1500, 2e5) / 50);
    if (bandCache[key]) return bandCache[key];
    var Tk = key * 50, out = {};
    for (var b in BANDS_NM) out[b] = planckFrac(Tk, BANDS_NM[b][0], BANDS_NM[b][1]);
    bandCache[key] = out;
    return out;
  }

  /* ---- what each band does, per unit of the star's light ---------------
   * Calibrated against the Sun at 1 AU, outside any air:
   *   glare 0.3 there (bright, bearable), 3 at 0.3 AU (blinding);
   *   uv    1.5e-4 Sv/h behind the canopy. Doses here recover with a
   *         fortnight's half-life, so a pilot who never left 1 AU would
   *         settle at rate x 520 h - about 0.08 Sv, under the first warning.
   *         The first cut of this was 0.01, which settles at 5 Sv: lethal,
   *         for flying a trade run round a yellow star. Scooping, at a few
   *         solar radii, is ~2500x the 1 AU figure: an hour unfiltered
   *         earns the first warning, which is the point of the coat.
   * These are game units with the right SHAPE (inverse square, the band
   * fraction from the star's own temperature), not dosimetry. */
  var SUN_BLUE_UVA = 0.215, SUN_UVBC = 0.037;      // the blackbody at 5778 K, near enough
  var GLARE_K = 0.3 / SUN_BLUE_UVA;
  var UV_K = 1.5e-4 / SUN_UVBC;

  /* ---- the glare on the glass (main.js drawCanopyGlare, render.js
   * drawGlass) --------------------------------------------------------------
   * Every number the canopy is lit by, in one place, as a pure function of
   * what got through the filters, so it can be measured and pinned.
   * Astra, 2026-12-20: "cockpit glare was still too high." Measured over
   * 673 ports in 12 galaxies: median port glare 0.07, 6% over 0.6, 3% over
   * 1.5; arrival 0.02. What was wrong was not the steady light but:
   *   - the flare flash, a white fill up to 0.5 alpha at the same strength
   *     anywhere in the system, on 2% of the time at a typical habitable
   *     zone and up to 13% (far more under time warp);
   *   - the veil starting at 0.6 (inside 0.7 AU of the Sun) and reaching a
   *     0.9-alpha bloom, which read as whiteout well before it should;
   *   - the canopy's own bloom (drawGlass, from 2026-11) at 0.30 alpha
   *     whatever the distance, as bright at Neptune as at Earth.
   * So, from here:
   *   veil   from glare 1.0 (inside ~0.55 AU of the Sun), over 6, capped
   *          at 0.55 - a bright haze near the inner worlds, never a wall;
   *   flash  the flare's own light here (exposure.flareGlare) x 0.15, cap
   *          0.3: a flicker at the habitable zone, a real flash close in,
   *          nothing at the outer moons;
   *   bloom  the old canopy bloom's strength, 0.2 + glare up to 1: half
   *          its old brightness at the habitable zone, full only close in;
   *   dark   the photochromic layer, unchanged: as hard as the RAW light. */
  var GLARE_VEIL_FROM = 1.0, GLARE_VEIL_SPAN = 6, GLARE_VEIL_MAX = 0.55;
  var GLARE_FLASH_K = 0.15, GLARE_FLASH_MAX = 0.3;
  var FLARE_GLARE = 1;           // a big flare at most doubles the star's blue light, at first
  function canopyGlare(seen, flareSeen, raw, filtered) {
    seen = seen || 0;
    return {
      veil: clamp((seen - GLARE_VEIL_FROM) / GLARE_VEIL_SPAN, 0, GLARE_VEIL_MAX),
      flash: Math.min(GLARE_FLASH_MAX, GLARE_FLASH_K * (flareSeen || 0)),
      bloom: clamp(0.2 + seen, 0.2, 1),
      dark: filtered ? clamp(((raw || 0) - 0.4) * 0.12, 0, 0.42) : 0
    };
  }
  /* Chromospheric UV: on an active star the hot layer above the surface
   * outshines the photosphere in the far UV by orders of magnitude. Scaled
   * off the X-ray ratio, which is the same field doing the heating. */
  var CHROMO_UV = 40;

  /* ---- convection, rotation, the dynamo --------------------------------- */

  /* How deep the convective envelope goes, as a fraction of the radius.
   * Fully convective under 0.35 suns; 0.29 at one sun (the real Sun's base
   * is at 0.713 R); a steep fall above one sun, so an F star has a skin and
   * an A star nothing that drives a dynamo. Kraft break near 6250 K is where
   * the fall gets steep - the same break that splits slow from fast
   * rotators on the real main sequence. */
  function convectionDepth(massSol, temp) {
    if (massSol <= 0.35) return 1;
    var d = massSol <= 1 ? 0.29 * Math.pow(massSol, -1.6) : 0.29 * Math.pow(massSol, -6);
    if (temp > 7200) d *= Math.max(0, 1 - (temp - 7200) / 1500);
    return clamp(d, 0, 1);
  }

  /* Convective turnover time, days (Wright et al. 2011, eq. 11). */
  function turnoverDays(massSol) {
    var lm = Math.log(clamp(massSol, 0.08, 1.4)) / Math.LN10;
    return Math.pow(10, 1.16 - 1.49 * lm - 0.54 * lm * lm);
  }

  /* L_X / L_bol from the Rossby number: saturated below 0.13, then a power
   * law (Wright et al. 2011, beta = -2.7). The Sun, Ro ~1.7, comes out near
   * 7e-7 - its real value swings 1e-7 to 1e-6 over a cycle. */
  var RX_SAT = Math.pow(10, -3.13), RO_SAT = 0.13, RO_BETA = -2.7;
  function xrayRatio(ro) { return ro <= RO_SAT ? RX_SAT : RX_SAT * Math.pow(ro / RO_SAT, RO_BETA); }

  /* The one 0-1 number the rest of the game reads: log L_X/L_bol from 10^-7.5
   * (nothing) to saturation. The Sun is ~0.3. */
  function activityOf(rx) { return clamp((Math.log(rx) / Math.LN10 + 7.5) / (7.5 - 3.13), 0, 1); }

  /* A rotation period, days, hashed off the star. Red dwarfs split in two -
   * a fast-spinning, saturated young population and a slow old one - which
   * is what the surveys find (Newton et al. 2016). Sun-like stars are mostly
   * slow, with a young fast tail. A stars spin fast and do not care. */
  function rotationDays(cls, massSol, tag) {
    var u = h01(tag + '|rot'), v = h01(tag + '|rot2');
    if (cls === 'M') return u < 0.4 ? 0.2 * Math.pow(50, v) : 30 * Math.pow(5, v);
    if (cls === 'K') return u < 0.18 ? 1 + 9 * v : 15 + 35 * v;
    if (cls === 'G') return u < 0.15 ? 1 + 9 * v : 12 + 28 * v;
    if (cls === 'F') return 2 + 12 * v;
    return 0.5 + 2.5 * v;
  }

  /* ---- the profile -------------------------------------------------------
   * Everything about a star that does not depend on time. Cached per star
   * object in a WeakMap, so nothing is written onto the body: the universe
   * fingerprint and every save see exactly the objects they saw before. */
  var profiles = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /* The tag every hash here is salted with: the star's own facts, and
   * nothing else. Not the system seed, though the first cut took one: the
   * renderer asks about a star it was handed with no system attached, the
   * profile is cached per object, and whichever caller came first would
   * have decided every storm for the rest of the visit. Mass and
   * temperature are drawn off the seed to twelve figures, so this is as
   * unique as the seed was, and every caller gets the same answer. */
  function tagOf(star) {
    return (star.id || 'b0') + '|' + (star.name || '') + '|' +
           Number(star.mass || 0).toPrecision(12) + '|' + (star.temp || 0);
  }

  /* `seed` is accepted and ignored (see tagOf): kept so a call written
   * either way is right. */
  function profile(star, seed) {
    if (!star) return null;
    if (profiles && profiles.has(star)) return profiles.get(star);
    var p = buildProfile(star, tagOf(star));
    if (profiles) profiles.set(star, p);
    return p;
  }

  /* The galaxy's kind codes (generate.js EXOTIC_KINDS: the stranger suns of
   * 1.8.0 and the magnetar) onto the names this file reasons in. Anything
   * unknown is treated as the main sequence its mass and light say. */
  var KIND_OF = { mag: 'magnetar', ns: 'pulsar', wd: 'whitedwarf', B: 'bluegiant', giant: 'giant' };
  function kindOf(star) { return (star && KIND_OF[star.exotic]) || null; }

  function buildProfile(star, tag) {
    var exotic = kindOf(star);
    var massSol = (star.mass || M_SUN) / M_SUN;
    var temp = star.temp || 5778;
    var lum = star.luminosity || 1;
    var cls = star.type || 'G';
    var fr = bandFractions(temp);
    var p = {
      tag: tag, kind: exotic || 'main', cls: cls, massSol: massSol, temp: temp,
      lum: lum, radius: star.radius || R_SUN,
      bands: fr, conv: 0, tauC: 0, rotDays: 1, rossby: 99, rx: 1e-8, activity: 0,
      spots: 0, granCells: 30, hardBase: 0, chromo: 0,
      /* the two schedules (see EVENTS below) */
      loopRate: 0.3, loopLife: [1500, 6000], snapP: 0.3, symP: 0.25,
      eMin: 0.005, bigPerDay: 0.2, cmeEscape: 1, cmeSpeed: [300, 2500], cmeWidth: [15, 50],
      /* The hazard calibration, per unit of snap energy RELATIVE to e0 (the
       * smallest snap that counts as big on this star), times hazS (the
       * star's own luminosity; 1 for the magnetar, whose numbers are
       * absolute). The first cut used absolute energies over r^2, and a dim
       * star's habitable zone sits so close that 31 of 38 M dwarfs settled
       * at a lethal dose for anyone living there: a flare star's eruptions
       * are small in joules and huge against its faint light, so scaling by
       * the light keeps a habitable zone a habitable zone, whatever the
       * star. Measured with tools/measure-stellar.cjs (doctrine 6). */
      stormK: 0.01, flareUv: 0.0004, flareHard: 0.0003, flareTau: 300,
      e0: 0.3 * Math.pow(Math.max(0.01, lum), 0.25), hazS: lum,
      giantPerDay: 0, giantE: 0, visScale: 1
    };
    /* The star's spin axis and starting phase: hashed, so the loops ride
     * round with it the same way every visit. */
    var ax = h01(tag + '|ax'), ay = h01(tag + '|ay');
    var th = Math.acos(1 - 2 * (0.02 + 0.2 * ax)), ph = TAU * ay;
    p.axis = { x: Math.sin(th) * Math.cos(ph), y: Math.sin(th) * Math.sin(ph), z: Math.cos(th) };
    p.phase0 = TAU * h01(tag + '|ph0');

    if (exotic === 'magnetar') {
      /* No convection; the field does it all. Periods of 2-12 s are the
       * observed range. Persistent emission ~1e28 W in hard X-rays puts a
       * lethal dose rate at 1 AU (an honest consequence, not a tuning
       * choice): you work a magnetar from far out, filtered, or not at all. */
      p.rotDays = (2 + 10 * h01(tag + '|rot')) / DAY;
      p.activity = 1;
      p.rx = 1;
      p.hardBase = MAG_HARD_K * lum;
      p.loopRate = 40; p.loopLife = [8, 90]; p.snapP = 0.95; p.symP = 0.6;
      p.eMin = 0.05; p.bigPerDay = 40; p.cmeEscape = 1;
      p.cmeSpeed = [0.25 * C_KMS, 0.8 * C_KMS]; p.cmeWidth = [20, 70];
      /* Per unit of its own (X-ray) light, like every star here, so the
       * numbers hold at the same place in its layout whatever its
       * temperature: at its remnant belt (rings.js, 6-12 sqrt(L) AU) the
       * hard glow is ~0.05 Sv/h bare, an ordinary snap's storm peaks near
       * 0.02 P and the 267x cap near 18 P; a giant flare's is a hundred P
       * and more, lethal through any shield. The first cut was absolute and
       * calibrated at 120 AU, which the stranger suns' layout (R^2 T^4, a
       * hundred-odd suns) put the belts nowhere near. */
      p.e0 = 0.3; p.hazS = lum;
      p.stormK = 0.79; p.flareUv = 0; p.flareHard = 0.27; p.flareTau = 0.6;
      p.giantPerDay = 1 / 45; p.giantE = 400;
      /* Drawn far bigger than the 12 km it is: what you see is the
       * magnetosphere's glow, out to VIS_MAG km, with the star a spark in
       * the middle. */
      p.visScale = MAGNETAR_VIS_KM / Math.max(1, p.radius);
      p.granCells = 0;
      return p;
    }
    if (exotic === 'pulsar') {
      /* A rotation-powered neutron star: no field loops to snap on a crust
       * this old, and its wind is a heat load (sim.js pulsarFlux), not a
       * storm schedule. What it adds here is its hard light - a pulsar
       * glows in X-ray and gamma too, a fraction of a magnetar's, so the
       * laminate earns its slot at the innermost worlds (~0.5 Sv/h at
       * 0.03 AU, background past 1 AU). */
      p.rotDays = (0.033 + 0.97 * h01(tag + '|rot')) / DAY;
      p.rx = 1e-7; p.activity = 0;
      p.hardBase = 0.0005;
      p.loopRate = 0; p.bigPerDay = 0; p.cmeEscape = 0;
      p.e0 = 0.3; p.hazS = 1;
      p.granCells = 0;
      return p;
    }
    if (exotic === 'giant') {
      /* A red giant: a convective envelope most of the way down and a
       * rotation slowed to hundreds of days as it swelled. Turnover times
       * in a giant's envelope run to a hundred-odd days (Gunn et al. 1998),
       * so the Rossby number lands near the Sun's or above: most giants are
       * quiet, a few are not. Past the coronal dividing line (the M giants,
       * under ~3900 K) the corona all but vanishes (Linsky & Haisch 1979).
       * Granules are the size of the star's pressure scale height, and a
       * giant's is enormous: a handful of cells across the disc. */
      p.conv = 0.7;
      p.tauC = 150;
      p.rotDays = 200 + 800 * h01(tag + '|rot');
      p.rossby = p.rotDays / p.tauC;
      p.rx = Math.max(1e-8, xrayRatio(p.rossby) * (temp < 3900 ? 0.1 : 1));
      p.activity = activityOf(p.rx);
      var ag = p.activity;
      p.chromo = CHROMO_UV * p.rx;
      p.spots = 0.004 + 0.2 * ag * ag * ag;
      p.granCells = 8;
      p.loopRate = 0.2 + 2 * ag;
      p.loopLife = [Math.round(6000 * (1.6 - ag)), Math.round(30000 * (1.6 - ag))];
      p.snapP = 0.3 + 0.5 * ag; p.symP = 0.2 + 0.4 * ag;
      p.eMin = 0.004 * (0.3 + 3 * ag) * Math.pow(Math.max(0.01, lum), 0.25);
      p.bigPerDay = 0.1 + 1.2 * Math.pow(ag / 0.3, 1.4);
      p.stormK = 0.01 * (0.5 + 2 * ag);
      /* Slow: a giant's escape speed is a tenth of the Sun's. */
      p.cmeSpeed = [150, 900];
      return p;
    }
    if (exotic === 'whitedwarf') {
      /* Degenerate, slow-ish, no envelope to boil. A thin convective layer
       * exists in cool DA dwarfs and does very little. Hot ones are UV
       * lamps: that is the whole of their hazard, and the planck fractions
       * above already say so. */
      p.rotDays = (1 + 23 * h01(tag + '|rot')) / 24;
      p.conv = temp < 12000 ? 0.002 : 0;
      p.rx = 1e-7; p.activity = activityOf(p.rx);
      p.loopRate = 0.05; p.snapP = 0.2; p.bigPerDay = 0.02; p.eMin = 0.002;
      p.granCells = temp < 12000 ? 70 : 0;
      return p;
    }
    if (exotic === 'bluegiant') {
      /* Radiative envelope, convective core: no surface dynamo. A hot,
       * line-driven wind whose shocks make some X-rays (L_X ~ 1e-7 L_bol,
       * the canonical O/B relation). The hazard is the light itself. */
      p.rotDays = 0.8 + 2 * h01(tag + '|rot');
      p.conv = 0;
      p.rx = 1e-7; p.activity = activityOf(p.rx);
      p.hardBase = 0.0004 * lum / 1000;
      p.loopRate = 0.15; p.snapP = 0.25; p.bigPerDay = 0.3; p.eMin = 0.01;
      p.granCells = 0;
      return p;
    }

    /* THE MAIN SEQUENCE: convection -> rotation -> Rossby -> activity. */
    p.conv = convectionDepth(massSol, temp);
    p.tauC = turnoverDays(massSol);
    p.rotDays = rotationDays(cls, massSol, tag);
    p.rossby = p.rotDays / p.tauC;
    /* No envelope, no dynamo: an A star's X-ray ratio is the wind floor,
     * however fast it spins. smooth() from a 1% to a 6% envelope. */
    var dyn = smooth(0.01, 0.06, p.conv);
    p.rx = Math.max(1e-8, xrayRatio(p.rossby) * dyn + 1e-8 * (1 - dyn));
    p.activity = activityOf(p.rx);
    var a = p.activity;
    p.chromo = CHROMO_UV * p.rx;
    /* Spots: the Sun at ~1%, a saturated dwarf near a third of its face. */
    p.spots = 0.004 + 0.32 * a * a * a;
    /* Granules scale with the pressure scale height, T/g, so they are big on
     * a hot puffy star and fine on a dense red dwarf. Cells per radius for
     * the shader, logarithmic, held inside what reads on screen. */
    var g = massSol / Math.pow(p.radius / R_SUN, 2);
    var hp = (temp / 5778) / Math.max(0.05, g);
    p.granCells = p.conv > 0.005 ? clamp(46 - 10 * Math.log(hp) / Math.LN10, 18, 70) : 0;
    /* THE SCHEDULES. A quiet star still shows a loop or two; an active one
     * is crowded with them, they live shorter, snap more often, and snap
     * each other. */
    /* The storms scale with the dynamo as well as the light: a saturated
     * dwarf's CMEs carry five times the Sun's, per unit of its light. */
    p.stormK = 0.01 * (0.5 + 2 * a);
    p.loopRate = 0.4 + 5 * a;                                // new loops per fine bucket
    p.loopLife = [Math.round(900 * (1.6 - a)), Math.round(5400 * (1.6 - a))];
    p.snapP = 0.35 + 0.6 * a;
    p.symP = 0.25 + 0.45 * a;
    /* The smallest snap worth a flicker, in units where 1 is a large X-class
     * solar flare. A red dwarf's flares are small in absolute terms (it has
     * less to give), and huge against its faint light. */
    p.eMin = 0.004 * (0.3 + 3 * a) * Math.pow(Math.max(0.01, lum), 0.25);
    /* Snaps big enough to matter, per day: the Sun ~2.5 (real: 0.5-6 CMEs a
     * day over a cycle), a saturated dwarf ~30. */
    p.bigPerDay = 0.15 + 2.2 * Math.pow(a / 0.3, 1.4);
    /* A strong overlying field holds most of an active dwarf's eruptions
     * down (Alvarado-Gomez et al. 2018): the flare still happens, the CME
     * mostly does not escape. Real physics, and it keeps a flare star's
     * habitable zone a hazard rather than a wall. */
    p.cmeEscape = 1 - 0.65 * smooth(0.5, 1, a);
    return p;
  }

  /* ---- the magnetar, as drawn ------------------------------------------- */
  var MAGNETAR_VIS_KM = 900;
  /* Sv/h of hard light at 1 AU per sun of a magnetar's luminosity (see the
   * magnetar's profile): 0.05 Sv/h at 6 sqrt(L) AU. */
  var MAG_HARD_K = 1.8;
  /* Where a jump into a magnetar's system comes out, in sqrt(L) AU (main.js
   * enterSystem): its field fouls a slipspace exit the way a gravity well
   * does, and this far out the glow is ~0.03 Sv/h bare - time to fit the
   * laminate or turn round. */
  var MAG_ARRIVE_REL = 8;
  /* The radius a star is DRAWN at, km: its own, except a magnetar's, whose
   * glow is what you see (main.js sizes the disc by this, gl.js traces it). */
  function drawnRadius(star) {
    return kindOf(star) === 'magnetar' ? MAGNETAR_VIS_KM : (star && star.radius) || 1;
  }

  /* What the star shader needs at t: the star's turned axes (world), the
   * loops worth drawing, and the numbers that shape its surface. Cached for
   * one t per star, so a frame that draws a star twice (the view and a
   * panel) pays once. */
  var frameCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function visual(star, t, maxLoops, samples) {
    var p = profile(star);
    if (!p) return null;
    var hit = frameCache && frameCache.get(star);
    if (hit && hit.t === t && hit.n === maxLoops) return hit;
    var out = {
      t: t, n: maxLoops, p: p,
      e1: starToWorld(p, { x: 1, y: 0, z: 0 }, t),
      e2: starToWorld(p, { x: 0, y: 1, z: 0 }, t),
      ax: starToWorld(p, { x: 0, y: 0, z: 1 }, t),
      loops: visibleLoops(p, t, maxLoops, samples)
    };
    if (frameCache) frameCache.set(star, out);
    return out;
  }

  /* ---- EVENTS -----------------------------------------------------------
   * Two schedules, at two grains, because they answer two questions:
   *
   *   FINE (FINE_S buckets): the loops you SEE. Short memory - only the last
   *   few buckets matter - so it is evaluated only for a star on screen.
   *   Most of its snaps are harmless flickers.
   *
   *   BIG (BIG_S buckets): the snaps that MATTER - flares worth a dose and
   *   the CMEs that carry storms. A storm can be days in flight, so this one
   *   has a long memory; its buckets are cached so a frame costs a lookup.
   *   Each big snap also shows: it is injected into the fine list as a loop
   *   that snaps at that moment, so every storm you are warned about began
   *   as a break you could have watched happen. */
  var FINE_S = 300, BIG_S = 3600;

  function poissonCount(r, lambda) {
    /* Knuth, from the bucket's own stream. lambda is small. */
    var L = Math.exp(-Math.min(60, lambda)), k = 0, p = 1;
    do { k++; p *= r.next(); } while (p > L && k < 200);
    return k - 1;
  }

  /* A footpoint latitude: active bands, like the Sun's, migrating nothing -
   * the cycle is not modelled. Magnetars and the rest anywhere. */
  function footLat(p, r) {
    if (p.kind !== 'main') return Math.asin(2 * r.next() - 1);
    var band = 0.1 + 0.45 * r.next();
    return (r.next() < 0.5 ? -1 : 1) * band;
  }

  /* One loop's own facts, from its bucket's stream. Times are absolute. */
  function makeLoop(p, r, bucketT, bucketS, idTag) {
    var t0 = bucketT + r.next() * bucketS;
    var life = p.loopLife[0] + (p.loopLife[1] - p.loopLife[0]) * r.next();
    var lat = footLat(p, r), lon = TAU * r.next();
    var span = (p.kind === 'magnetar' ? 0.25 + 0.9 * r.next() : 0.05 + 0.35 * r.next());
    var orient = TAU * r.next();
    /* A magnetar's loops were 0.8-4.3 drawn radii and dwarfed the glow they
     * come out of, reading as a propeller rather than a field: held to
     * within the halo's reach now. Same draw. */
    var height = (p.kind === 'magnetar' ? 0.6 + 1.8 * r.next() : 0.04 + 0.30 * r.next());
    /* E from a power law, dN/dE ~ E^-1.8 (the solar flare distribution). */
    var e = p.eMin * Math.pow(Math.max(1e-6, r.next()), -1 / 0.8);
    var snaps = r.next() < p.snapP;
    var tSnap = snaps ? t0 + life * (0.45 + 0.5 * r.next()) : Infinity;
    return {
      id: idTag, t0: t0, life: life, lat: lat, lon: lon, span: span, orient: orient,
      height: height, e: Math.min(e, 50), tSnap: tSnap, natural: tSnap,
      writheF: 0.06 + 0.25 * r.next(), writheP: TAU * r.next(), twist: 0.4 + 1.6 * r.next(),
      big: false
    };
  }

  var fineCache = {};
  var fineKeys = [];
  function fineBucket(p, k) {
    var key = p.tag + '#' + k;
    var hit = fineCache[key];
    if (hit) return hit;
    var r = new RNG(p.tag + '|fine|' + k);
    var n = poissonCount(r, p.loopRate);
    var out = [];
    for (var i = 0; i < n; i++) out.push(makeLoop(p, r, k * FINE_S, FINE_S, 'f' + k + '.' + i));
    fineCache[key] = out;
    fineKeys.push(key);
    if (fineKeys.length > 4000) delete fineCache[fineKeys.shift()];
    return out;
  }

  /* A big snap: when, where on the star, how big, and - if it opens the
   * field - the CME it throws: an inertial direction (the star's turn at
   * that moment is applied, so a storm leaves along the line the loop stood
   * on), a speed and a half-width. */
  var bigCache = {};
  var bigKeys = [];
  function bigBucket(p, k) {
    var key = p.tag + '#B' + k;
    var hit = bigCache[key];
    if (hit) return hit;
    var r = new RNG(p.tag + '|big|' + k);
    var lambda = p.bigPerDay * BIG_S / DAY;
    var n = poissonCount(r, lambda);
    var out = [];
    for (var i = 0; i < n; i++) out.push(makeBig(p, r, k * BIG_S, BIG_S, 'B' + k + '.' + i, false));
    if (p.giantPerDay > 0) {
      /* The magnetar's giant flare: its own draw, rare, enormous. */
      var rg = new RNG(p.tag + '|giant|' + k);
      if (rg.next() < p.giantPerDay * BIG_S / DAY) out.push(makeBig(p, rg, k * BIG_S, BIG_S, 'G' + k, true));
    }
    bigCache[key] = out;
    bigKeys.push(key);
    if (bigKeys.length > 6000) delete bigCache[bigKeys.shift()];
    return out;
  }

  /* The odds that a snap of energy e opens the field above it and throws a
   * storm. One copy: makeBig rolls against it, and the field view
   * (regionOf, below) shows it to the pilot as the honest forecast - the
   * roll itself is the one thing about a winding region nobody can read
   * off the star beforehand. */
  function eruptOdds(p, e) {
    return p.cmeEscape * clamp(0.35 + 0.35 * Math.log(1 + e / p.e0) / Math.LN10, 0, 1);
  }

  function makeBig(p, r, bucketT, bucketS, idTag, giant) {
    var t = bucketT + r.next() * bucketS;
    var lat = footLat(p, r), lon = TAU * r.next();
    /* Big snaps start where the power law's tail does: E >= 0.3 for a main
     * sequence star (an M-class flare and up), scaled for the rest. */
    var e0 = p.e0;
    /* Capped at 267 e0 - the Carrington event against an ordinary M flare,
     * roughly. The cap was 80 absolute, which let a red dwarf's tail run to
     * 800 times its floor while the Sun's stopped at 267: the cap belongs
     * to the star, like the floor. The draw count is unchanged. */
    var e = giant ? p.giantE * (0.5 + r.next()) : e0 * Math.min(267, Math.pow(Math.max(1e-6, r.next()), -1 / 0.8));
    var escapes = r.next() < eruptOdds(p, e);
    /* Speed rises with size, as it does on the Sun (the fastest CMEs come
     * with the biggest flares). Drawn independently at first, which sent a
     * capped storm out at 300 km/s and had it sit on a habitable zone for
     * three days - 7 Sv through a shield, from one event. Same draw, now
     * leaned on by the energy: a big one is quicker past, and gives less
     * warning. */
    var big01 = giant ? 1 : clamp(Math.log(e / e0) / Math.log(267), 0, 1);
    var v = p.cmeSpeed[0] + (p.cmeSpeed[1] - p.cmeSpeed[0]) * clamp(0.65 * Math.pow(r.next(), 1.5) + 0.35 * big01 * (1 + big01) / 2 + 0.2 * big01, 0, 1);
    var w = (p.cmeWidth[0] + (p.cmeWidth[1] - p.cmeWidth[0]) * r.next()) * Math.PI / 180;
    var depth = 0.3 + 0.15 * r.next();          // the storm's thickness, as a share of its reach
    var dirL = latLonDir(lat, lon);
    var dir = starToWorld(p, dirL, t);
    return { id: idTag, t: t, lat: lat, lon: lon, e: e, giant: !!giant,
             cme: escapes, speed: v, halfWidth: w, depth: depth, dir: dir };
  }

  /* ---- the star's frame ---------------------------------------------------
   * Loops are placed in the star's own (rotating) frame and turned into
   * world axes by its spin at t. The basis is built off the hashed axis. */
  function latLonDir(lat, lon) {
    var c = Math.cos(lat);
    return { x: c * Math.cos(lon), y: c * Math.sin(lon), z: Math.sin(lat) };
  }
  function starBasis(p) {
    if (p._basis) return p._basis;
    var a = p.axis;
    var ref = Math.abs(a.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var e1 = V.norm(V.cross(ref, a)), e2 = V.cross(a, e1);
    p._basis = { e1: e1, e2: e2, a: a };
    return p._basis;
  }
  function spinAngle(p, t) {
    var per = p.rotDays * DAY;
    /* Folded before the multiply would lose a magnetar's phase to float
     * precision after a few years of game time. */
    return p.phase0 + TAU * ((t % per) / per);
  }
  function starToWorld(p, v, t) {
    var B = starBasis(p), ang = spinAngle(p, t);
    var c = Math.cos(ang), s = Math.sin(ang);
    var x = v.x * c - v.y * s, y = v.x * s + v.y * c;
    return {
      x: B.e1.x * x + B.e2.x * y + B.a.x * v.z,
      y: B.e1.y * x + B.e2.y * y + B.a.y * v.z,
      z: B.e1.z * x + B.e2.z * y + B.a.z * v.z
    };
  }

  /* ---- the loops alive at t, with the avalanches applied -----------------
   * Every loop from the buckets that can still be alive, plus the big snaps
   * of the last few hours as loops of their own. Then the cascade: walk the
   * snaps in time order, and a snap within SYM_RANGE of a living loop snaps
   * that one too, SYM_DELAY later, with probability symP - hashed off the
   * pair, so the same avalanche runs the same way every time. A loop
   * snapped early can snap others in turn; that is what makes a quiet
   * minute turn into a chain of breaks across an active region. */
  var SYM_RANGE = 0.6;                          // radians on the star
  function loopsAt(p, t) {
    if (!p || p.loopRate <= 0) return [];
    var maxLife = p.loopLife[1] * 1.05;
    var k1 = Math.floor(t / FINE_S), k0 = Math.floor((t - maxLife) / FINE_S);
    var list = [];
    for (var k = k0; k <= k1; k++) {
      var b = fineBucket(p, k);
      for (var i = 0; i < b.length; i++) list.push(cloneLoop(b[i]));
    }
    /* The big snaps of the last few hours, each a loop that breaks at its
     * moment. Its life is set so the break falls three-quarters through. */
    var kb1 = Math.floor(t / BIG_S), kb0 = Math.floor((t - 3 * BIG_S) / BIG_S);
    for (var kb = kb0; kb <= kb1; kb++) {
      var bb = bigBucket(p, kb);
      for (var j = 0; j < bb.length; j++) {
        var ev = bb[j];
        var life = Math.max(p.loopLife[0], 0.6 * p.loopLife[1]);
        list.push({
          id: ev.id, t0: ev.t - 0.75 * life, life: life, lat: ev.lat, lon: ev.lon,
          span: p.kind === 'magnetar' ? 1.1 : 0.25 + 0.1 * Math.min(3, ev.e),
          orient: TAU * h01(ev.id + 'o'), height: p.kind === 'magnetar' ? 2.6 : 0.32,
          e: ev.e, tSnap: ev.t, natural: ev.t,
          writheF: 0.18, writheP: TAU * h01(ev.id + 'w'), twist: 2.2, big: true, cme: ev.cme
        });
      }
    }
    /* Only what has been born and not yet faded can trigger or be triggered. */
    list = list.filter(function (L) { return L.t0 <= t && t < L.t0 + L.life + 60; });
    cascade(p, list);
    return list;
  }

  function cloneLoop(L) {
    var o = {};
    for (var k in L) o[k] = L[k];
    return o;
  }

  function cascade(p, list) {
    if (list.length < 2 || p.symP <= 0) return;
    var order = list.slice().sort(function (a, b) { return a.tSnap - b.tSnap; });
    var dirs = list.map(function (L) { return latLonDir(L.lat, L.lon); });
    for (var oi = 0; oi < order.length; oi++) {
      var src = order[oi];
      if (!isFinite(src.tSnap)) break;
      var sd = latLonDir(src.lat, src.lon);
      for (var j = 0; j < list.length; j++) {
        var L = list[j];
        if (L === src || L.tSnap <= src.tSnap) continue;
        if (L.t0 > src.tSnap || L.t0 + L.life < src.tSnap) continue;    // not alive then
        var d = dirs[j];
        var cosA = sd.x * d.x + sd.y * d.y + sd.z * d.z;
        if (cosA < Math.cos(SYM_RANGE)) continue;
        if (h01(src.id + '>' + L.id) >= p.symP) continue;
        var delay = (p.kind === 'magnetar' ? 0.3 : 4) + (p.kind === 'magnetar' ? 2 : 50) * h01(L.id + '<' + src.id);
        var ts = src.tSnap + delay;
        if (ts < L.tSnap) {
          L.tSnap = ts;
          L.triggered = src.id;
        }
      }
      /* The list changed under the sort; re-sort the tail so a loop snapped
       * early gets its own turn to trigger. Small lists, cheap. */
      var tail = order.slice(oi + 1).sort(function (a, b) { return a.tSnap - b.tSnap; });
      for (var ti = 0; ti < tail.length; ti++) order[oi + 1 + ti] = tail[ti];
    }
  }

  /* ---- a loop's shape at t, in the star's frame (radius 1) ---------------
   * A loop is an arch over two footpoints, its apex at `height` radii above
   * the surface. It EMERGES over its first fifth, then swells and twists
   * toward its break: the kink instability is the loop's own twist going
   * past what it can hold, and the writhe below is that twist made visible.
   * Two harmonics on top keep any two loops from moving alike.
   *
   * After the break the top tears open: the two legs fall back (the
   * post-flare loops), a flash sits at the X-point, and a plasmoid leaves
   * outward along the apex normal. Returns `samples` points along the loop
   * as {x,y,z} in radii from the star's centre, plus what the renderer
   * needs to draw the tear. */
  function loopShape(p, L, t, samples) {
    var age = t - L.t0;
    var n = samples || 7;
    var emerge = smooth(0, 0.2, age / L.life);
    var toSnap = isFinite(L.tSnap) ? L.tSnap - t : Infinity;
    var snapAge = toSnap < 0 ? -toSnap : -1;
    var pre = isFinite(L.tSnap) && toSnap >= 0 ? smooth(0.35, 0, toSnap / Math.max(1, L.life)) : 0;
    var fade = snapAge >= 0 ? Math.max(0, 1 - snapAge / (p.kind === 'magnetar' ? 20 : 240))
             : (age > L.life ? Math.max(0, 1 - (age - L.life) / 60) : 1);
    var h = L.height * (0.25 + 0.75 * emerge) * (1 + 0.6 * pre);
    if (snapAge >= 0) h *= Math.max(0.35, 1 - snapAge / 80);   // the legs relax downward
    var c = latLonDir(L.lat, L.lon);
    /* The two footpoints either side of the centre along `orient`. */
    var ref = Math.abs(c.z) < 0.95 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var u1 = V.norm(V.cross(ref, c)), u2 = V.cross(c, u1);
    var along = V.add(V.scale(u1, Math.cos(L.orient)), V.scale(u2, Math.sin(L.orient)));
    var side = V.cross(c, along);
    var half = L.span * 0.5 * (1 + 0.3 * pre);
    /* Writhe: speeds you can see at 1x on purpose (seconds, not the minutes
     * a real kink oscillation takes) - this is the request in so many words. */
    /* The first cut put the full twist into the sideways offset at up to
     * 0.8 of the loop's height and a helix of up to five half-turns along
     * it: seven samples of that drew lightning, not an arch. The twist now
     * bends the arch (one to two half-turns, never more than the samples
     * can carry) and the writhe sways it - a third of its height at the
     * worst, just before it goes. */
    var tw = Math.min(3, L.twist * (0.4 + 0.6 * emerge + 1.2 * pre));
    var w1 = Math.sin(t * L.writheF * TAU + L.writheP);
    var w2 = Math.sin(t * L.writheF * 2.7 * TAU + L.writheP * 1.9);
    var pts = [];
    for (var i = 0; i < n; i++) {
      var s = i / (n - 1);                       // 0..1 along the loop
      var ang = (s - 0.5) * 2 * half;            // angle from the centre, on the sphere
      var arch = Math.sin(s * Math.PI);          // 0 at the feet, 1 at the apex
      var rad = 1 + h * arch;
      var base = V.add(V.scale(c, Math.cos(ang)), V.scale(along, Math.sin(ang)));
      var helix = Math.sin(s * Math.PI * (1 + 0.35 * tw)) * arch;
      var off = (0.07 * tw * w1 * helix + 0.035 * w2 * Math.sin(s * Math.PI * 2)) * h;
      var pnt = V.add(V.scale(base, rad), V.scale(side, off));
      pts.push(starToWorld(p, pnt, t));
    }
    var apexL = V.scale(c, 1 + h);
    var normal = starToWorld(p, c, t);
    var out = { pts: pts, snapAge: snapAge, fade: fade, pre: pre, e: L.e, big: !!L.big,
                brightness: fade * (0.45 + 0.55 * emerge) * (1 + 1.5 * pre) * (0.6 + 0.4 * Math.min(1, L.e / (p.eMin * 4))),
                apex: starToWorld(p, apexL, t), normal: normal, id: L.id };
    if (snapAge >= 0) {
      /* The plasmoid: out along the normal, visibly, then gone. In radii. */
      var vis = p.kind === 'magnetar' ? 0.6 : 0.012;
      out.plasmoid = V.add(out.apex, V.scale(normal, vis * snapAge * (1 + Math.min(4, L.e))));
      out.flash = Math.exp(-snapAge / (p.kind === 'magnetar' ? 1.5 : 12)) * (0.6 + Math.min(2, L.e));
    }
    return out;
  }

  /* What to draw: at most `max` loops, the brightest first, with their
   * shapes. The renderer projects them; this decides what they are. */
  function visibleLoops(p, t, max, samples) {
    var list = loopsAt(p, t);
    var shapes = [];
    for (var i = 0; i < list.length; i++) {
      var sh = loopShape(p, list[i], t, samples);
      if (sh.fade <= 0.01) continue;
      shapes.push(sh);
    }
    shapes.sort(function (a, b) { return (b.brightness + (b.flash || 0)) - (a.brightness + (a.flash || 0)); });
    if (shapes.length > max) shapes.length = max;
    return shapes;
  }

  /* ---- THE WIND-UP: a storm seen coming (2026-12-21) -----------------------
   * Astra: "we need a way in game for a pilot to view the star's twisting
   * magnetic field lines to know that you are gonna have to brace your ship
   * with higher power to shields, and turn into the wind to minimize course
   * disturbance."
   *
   * Until this, a big snap came from nowhere. The hazard schedule (bigBucket)
   * said WHEN and WHERE, and the first a pilot knew was the flare's light.
   * What was drawn on the star was no help either: the surface model
   * (starsurface.js) wound its own regions up on its own clock, about its
   * own pole, so a tangle you could watch tightening had nothing to do with
   * the storm that arrived a day later. Two schedules, and only one of them
   * could hurt you.
   *
   * So the hazard schedule is the truth, and it now has a past. Every big
   * snap is the END of a region's winding: for `windupS` before it, that
   * place on the star holds an arcade of loops being sheared and twisted,
   * tighter the nearer it is to letting go. regionsAt() is that list at t.
   * The field view (fieldview.js) draws it, and exposureAt below still
   * reads the same buckets - so the region you watch is the one that hits
   * you, from the place you saw it, when its strain ran out. The star in
   * the flight view flashes where and when one goes (flashesAt, below,
   * through gl.js drawStarSurface). STILL OPEN: the loops that star draws
   * standing on itself are starsurface.js's own small regions on their own
   * clock - weather, with no storm behind it. Only the flash is tied.
   *
   * NOTHING IN THE SCHEDULE MOVED. No draw was added to a bucket's stream;
   * the wind-up, the threshold and the flare's length are functions of an
   * event the buckets already held (and one hash, salted by the star). The
   * same seed throws the same storms it threw before this.
   *
   * WHAT A PILOT CAN AND CANNOT KNOW, because a forecast that is certain is
   * a timetable:
   *   strain   shown rising. A region lets go somewhere between 70% and
   *            100% of what the instrument reads as full - its own limit,
   *            hashed, which the pilot does not see. Past 70% it can go at
   *            any time, and that is the honest thing to say about it.
   *   size     the stored energy, as a flare class. Readable: it is how
   *            much field is wound in.
   *   erupts   whether the snap opens the field and throws a storm, or the
   *            field above holds it down as a flare and nothing more. NOT
   *            readable: the pilot gets the odds (eruptOdds), which are the
   *            odds the schedule itself rolled against.
   *   aim      where the storm would go. Readable: straight out from where
   *            the region will be standing when it goes. */
  var WIND_LIVES = 2;            // a small snap winds for two of the star's longest loop lives
  var WIND_POW = 0.35;           // and a bigger one longer: more field takes longer to wind in
  var WIND_MIN_S = 120, WIND_MAX_S = 48 * 3600;
  var RELAX_SHARE = 0.25;        // the post-flare loops cool over a quarter of the wind-up
  var STRAIN_FLOOR = 0.7;        // no region lets go below this

  /* A snap's size against the star's own smallest big one, 1 to 267 (the
   * cap makeBig holds an ordinary snap to; a giant flare is off that
   * scale and is treated as the top of it). */
  function relOf(p, ev) { return ev.giant ? 267 : clamp(ev.e / p.e0, 1, 267); }

  /* How long a region winds before it lets go, seconds. The Sun's small
   * ones about four hours, its largest a day and more; a saturated dwarf's
   * under two hours; a magnetar's three minutes to twenty. */
  function windupS(p, ev) {
    return clamp(WIND_LIVES * p.loopLife[1] * Math.pow(relOf(p, ev), WIND_POW), WIND_MIN_S, WIND_MAX_S);
  }
  function maxWindupS(p) {
    return clamp(WIND_LIVES * p.loopLife[1] * Math.pow(267, WIND_POW), WIND_MIN_S, WIND_MAX_S);
  }
  /* How long the flare itself shows: the same decay starEvents gives its
   * light, held long enough to be seen and short enough to end. */
  function flareShowS(p, ev) {
    var tau = p.flareTau * (ev.giant ? 300 : Math.pow(Math.max(0.1, ev.e), 0.3));
    return clamp(8 * tau, p.kind === 'magnetar' ? 20 : 300, 4 * 3600);
  }

  /* The flare class a snap of this size is, on the scale pilots already
   * know from the Sun (C, M, X - each ten times the last), measured against
   * the star's own: its smallest big snap is M1, its cap X27. A red dwarf's
   * X-class is small in joules and reads X all the same, because against
   * its own light it is. */
  function flareClass(p, ev) {
    var lf = Math.log(relOf(p, ev)) / Math.LN10;          // 0 .. 2.43
    if (ev.giant) return 'GIANT';
    if (lf < 1) return 'M' + Math.pow(10, lf).toFixed(1).replace(/\.0$/, '');
    var x = Math.pow(10, lf - 1);
    return 'X' + (x < 9.95 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x));
  }

  /* Region `ev` at t: where it is in its winding, or null if it has not
   * begun or has finished. The shapes are starsurface.js regionState's own
   * (a 1.3 power on the way up, a tenth of the flare rising and the rest
   * falling, the relaxed loops fading), so the surface model can take one
   * for the other. */
  function regionOf(p, ev, t) {
    var W = windupS(p, ev), t0 = ev.t - W, Df = flareShowS(p, ev), Rx = RELAX_SHARE * W;
    if (t < t0 || t >= ev.t + Df + Rx) return null;
    var thr = STRAIN_FLOOR + (1 - STRAIN_FLOOR) * h01(p.tag + '|thr|' + ev.id);
    var r = { id: ev.id, ev: ev, lat: ev.lat, lon: ev.lon, e: ev.e, rel: relOf(p, ev), giant: !!ev.giant,
              cls: flareClass(p, ev), odds: eruptOdds(p, ev.e), cme: !!ev.cme,
              tSnap: ev.t, t0: t0, wind: W, flareS: Df, relaxS: Rx, thr: thr,
              speed: ev.speed, halfWidth: ev.halfWidth, dirSnap: ev.dir,
              u: 1, x: 0, F: 0, post: 0 };
    if (t < ev.t) {
      r.phase = 'winding'; r.u = (t - t0) / W; r.x = r.u;
      r.strain = thr * Math.pow(r.u, 1.3);
    } else if (t < ev.t + Df) {
      r.phase = 'flare'; r.x = (t - ev.t) / Df;
      r.F = r.x < 0.1 ? r.x / 0.1 : Math.exp(-(r.x - 0.1) / 0.28);
      r.strain = thr * (1 - 0.7 * smooth(0, 0.4, r.x));
      r.post = smooth(0.05, 0.5, r.x);
    } else {
      r.phase = 'relaxing'; r.x = (t - ev.t - Df) / Rx;
      r.strain = 0.3 * thr * (1 - smooth(0, 1, r.x));
      r.post = 1 - smooth(0, 1, r.x);
    }
    /* Where it stands now, in the world: the star has turned since it was
     * born and will have turned again by the time it goes (dirSnap). */
    r.dirNow = starToWorld(p, latLonDir(ev.lat, ev.lon), t);
    return r;
  }

  /* Every region winding, flaring or relaxing on this star at t, the next
   * to go first. One t is kept per star, so the view, the panel and the
   * surface asking in the same frame pay once. */
  var regionCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function regionsAt(p, t) {
    if (!p || (p.bigPerDay <= 0 && p.giantPerDay <= 0)) return [];
    var hit = regionCache && regionCache.get(p);
    if (hit && hit.t === t) return hit.list;
    var maxW = maxWindupS(p);
    var k0 = Math.floor((t - 4 * 3600 - RELAX_SHARE * maxW) / BIG_S), k1 = Math.floor((t + maxW) / BIG_S);
    var list = [];
    for (var k = k0; k <= k1; k++) {
      var bb = bigBucket(p, k);
      for (var j = 0; j < bb.length; j++) {
        var r = regionOf(p, bb[j], t);
        if (r) list.push(r);
      }
    }
    list.sort(function (a, b) { return a.tSnap - b.tSnap || (a.id < b.id ? -1 : 1); });
    if (regionCache) regionCache.set(p, { t: t, list: list });
    return list;
  }

  /* The flashes on this star's face at t, brightest first, at most `max`:
   * [{ id, dir (world, unit), w }]. For the drawn star (gl.js), so that the
   * flare a pilot sees out of the canopy is the snap the forecast was
   * winding toward and the storm's first warning - before this the drawn
   * star flashed only for the surface model's own regions, and a snap that
   * threw a 5 P storm showed nothing. `w` is in starsurface.js flashPeak's
   * units (1 an M1, about 3 an X1, capped at 8) times the light curve.
   * The caller hands in the time the light left. */
  function flashesAt(p, t, max) {
    var list = regionsAt(p, t), out = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.phase !== 'flare' || r.F <= 0.01) continue;
      out.push({ id: r.id, dir: r.dirNow, w: clamp(r.giant ? 8 : Math.sqrt(r.rel), 0.08, 8) * r.F });
    }
    out.sort(function (a, b) { return b.w - a.w || (a.id < b.id ? -1 : 1); });
    if (out.length > (max || 4)) out.length = max || 4;
    return out;
  }

  /* A storm's peak flux, P, `ang` radians off its axis where the inverse
   * square of the distance in AU is inv2: zero outside the cone, which has
   * a soft edge (a storm is densest on its axis). starEvents' own figure,
   * lifted out so the forecast quotes the number the storm will actually
   * arrive with. */
  function stormPeakAt(p, ev, inv2, ang) {
    if (ang > ev.halfWidth * 1.15) return 0;
    var cone = 1 - smooth(ev.halfWidth * 0.7, ev.halfWidth * 1.15, ang);
    /* Steeper than the flare (1.2): a big eruption is faster and denser,
     * and its shock accelerates more of what it sweeps up. */
    return p.stormK * p.hazS * Math.pow(ev.e / p.e0, 1.2) * inv2 * cone;
  }

  /* THE FORECAST at a place: for each star, its regions with what each
   * would mean HERE if it erupted - how far off its axis you are, the flux
   * it would arrive with, and how long after the snap. `facing` is how
   * squarely the region faces you now (1 at the middle of the disc you
   * see, negative round the back). Nothing here says whether it WILL erupt
   * (r.cme is carried for the surface model and for tests; a panel that
   * printed it would be a timetable).
   *
   * TWO AIMS, and which one a panel may show matters. `aim`, `peak` and
   * `inPath` are for where the region will be standing when it goes - the
   * storm's real axis, which is what exposureAt will deliver, and which a
   * test can hold the forecast to. But on a star that turns in half a day
   * that place is hours of rotation ahead of where the region is, and
   * printing it would print WHEN: the timetable again, by the back door.
   * `aimNow`, `peakNow` and `inPathNow` answer the question a pilot can
   * honestly be answered - "if it went this minute, would it reach me?" -
   * and at the moment it does go the two are the same thing.
   *
   * `seen`: as the place sees it, which is late by the light's flight (eight
   * minutes at a habitable zone). An instrument cannot do better, and a
   * flare's light and the news of its snap then arrive together. */
  function forecastAt(sys, pos, t, seen) {
    var out = [];
    if (!sys) return out;
    var Sim = global.Sim;
    var stars = sys.stars || (sys.root && sys.root.kind === 'star' ? [sys.root] : []);
    for (var i = 0; i < stars.length; i++) {
      var star = stars[i];
      if (!star || star.kind !== 'star') continue;
      var p = profile(star);
      var sp = Sim && Sim.bodyPosition && sys._cache ? Sim.bodyPosition(star, sys, t) : { x: 0, y: 0, z: 0 };
      var rel = V.sub(pos, sp);
      var rKm = Math.max(V.len(rel), (star.radius || 1) * 1.0001);
      var rAU = rKm / AU_KM, dir = V.scale(rel, 1 / rKm);
      var light = seen ? rKm / C_KMS : 0, tt = t - light;
      var regs = regionsAt(p, tt), rows = [];
      for (var j = 0; j < regs.length; j++) {
        var r = regs[j], d = r.dirSnap, n = r.dirNow;
        var aim = Math.acos(clamp(dir.x * d.x + dir.y * d.y + dir.z * d.z, -1, 1));
        var peak = stormPeakAt(p, r.ev, 1 / (rAU * rAU), aim);
        var row = {};
        for (var key in r) row[key] = r[key];
        row.aim = aim;
        row.inPath = peak >= STORM_REACH_P;
        row.peak = peak;
        row.facing = dir.x * n.x + dir.y * n.y + dir.z * n.z;
        row.aimNow = Math.acos(clamp(row.facing, -1, 1));
        row.peakNow = stormPeakAt(p, r.ev, 1 / (rAU * rAU), row.aimNow);
        row.inPathNow = row.peakNow >= STORM_REACH_P;
        row.flight = Math.max(0, rKm - star.radius) / r.speed;
        rows.push(row);
      }
      out.push({ star: star, p: p, pos: sp, rKm: rKm, rAU: rAU, dir: dir, regions: rows, t: tt, light: light });
    }
    return out;
  }

  /* ---- exposure at a point --------------------------------------------------
   * Everything every star in the system is throwing at `pos` at time t:
   *
   *   glare  dimensionless (0.3 = the Sun at 1 AU, 3 = blinding)
   *   uv     Sv/h behind the canopy, UV-B and UV-C
   *   hard   Sv/h behind a bare hull, hard X-ray and gamma
   *   storm  particle flux, P (1 P = 0.1 Sv/h unshielded; see sim.js)
   *   storms the storms you are inside, for the HUD: {star, e, eta: 0}
   *   coming the storms that will reach you, launched and on their way,
   *          whose cone you are in: {star, e, eta (s), peak (P)}
   *   flare  the flare light arriving now, as a share of its peak: what
   *          the HUD calls a flare by, wherever you are
   *   flareGlare  the blue and UV-A light that flare adds HERE, in glare's
   *          units - what the canopy flashes by (canopyGlare)
   *   wind   the storms you are inside as one vector, P, pointing the way
   *          they blow (out from their star): what pushes on a shield
   *
   * Light arrives at c: a flare is seen r/c after the snap, and a storm's
   * warning is honest about it - you are told when the light of the snap
   * reaches you, which is the earliest anyone could know. */
  var STORM_REACH_P = 0.003;     // below this a storm is not worth carrying
  function exposureAt(sys, pos, t, opts) {
    var out = { glare: 0, uv: 0, hard: 0, storm: 0, flare: 0, flareGlare: 0, storms: [], coming: [],
                wind: { x: 0, y: 0, z: 0 } };
    if (!sys) return out;
    var Sim = global.Sim;
    var stars = sys.stars || (sys.root && sys.root.kind === 'star' ? [sys.root] : []);
    for (var i = 0; i < stars.length; i++) {
      var star = stars[i];
      if (!star || star.kind !== 'star') continue;
      var p = profile(star);
      /* A hand-built system (the measuring tool, a test) has no position
       * cache and its star sits at the origin, where a primary always is. */
      var sp = Sim && Sim.bodyPosition && sys._cache ? Sim.bodyPosition(star, sys, t) : { x: 0, y: 0, z: 0 };
      var rel = V.sub(pos, sp);
      var rKm = Math.max(V.len(rel), (star.radius || 1) * 1.0001);
      var rAU = rKm / AU_KM;
      var inv2 = 1 / (rAU * rAU);
      var fr = p.bands;
      out.glare += GLARE_K * p.lum * (fr.blue + fr.uva) * inv2;
      out.uv += UV_K * p.lum * (fr.uvb + fr.uvc + p.chromo) * inv2;
      out.hard += p.hardBase * inv2;
      var dir = V.scale(rel, 1 / rKm);
      /* opts.noEvents: the steady light alone, for a page that describes a
       * star rather than a moment of it. */
      if (!(opts && opts.noEvents)) starEvents(p, star, sys, rKm, rAU, dir, t, out, opts);
    }
    return out;
  }

  /* The big snaps' light and storms at one place. */
  function starEvents(p, star, sys, rKm, rAU, dir, t, out, opts) {
    if (p.bigPerDay <= 0 && p.giantPerDay <= 0) return;
    var inv2 = 1 / (rAU * rAU);
    var light = rKm / C_KMS;
    /* How far back a storm can still be on its way: the slowest one's
     * flight time to here, plus its thickness, capped at forty days. */
    var back = Math.min(40 * DAY, (rKm / p.cmeSpeed[0]) * 1.8 + 2 * BIG_S);
    var k1 = Math.floor((t - light) / BIG_S) + 1, k0 = Math.floor((t - back) / BIG_S);
    for (var k = k0; k <= k1; k++) {
      var bb = bigBucket(p, k);
      for (var j = 0; j < bb.length; j++) {
        var ev = bb[j];
        var dtL = t - ev.t - light;              // seconds since its light got here
        /* THE FLARE: light, at once, decaying. */
        if (dtL >= 0) {
          var tau = p.flareTau * (ev.giant ? 300 : Math.pow(Math.max(0.1, ev.e), 0.3));
          if (dtL < tau * 8) {
            var shape = Math.exp(-dtL / tau);
            var rel = ev.e / p.e0;
            out.uv += p.flareUv * p.hazS * rel * shape * inv2;
            out.hard += p.flareHard * p.hazS * rel * shape * inv2;
            /* The flash, by the flare's size against the star's own: a red
             * dwarf's big flare whites out the glass as well as the Sun's. */
            var fl = shape * Math.min(1, rel / 10);
            /* ...but what the GLASS sees is that flare's light here, which
             * falls with distance like the star's own: a big one at most
             * doubles the star's blue light for a moment. The first cut
             * flashed the canopy by fl alone, the same white flash at the
             * outer moons as at the inner world, several times a day. */
            var fg = fl * FLARE_GLARE * GLARE_K * p.lum * (p.bands.blue + p.bands.uva) * inv2;
            if (fg > out.flareGlare) out.flareGlare = fg;
            if (fl > out.flare) {
              out.flare = fl;
              /* The brightest flare in view, by name, so the cockpit can
               * call it once rather than once a frame. */
              out.flareId = ev.id; out.flareE = ev.e; out.flareGiant = ev.giant; out.flareStar = star;
            }
          }
        }
        /* THE STORM. Inside the cone? The cone has a soft edge: a storm is
         * densest on its axis. */
        if (!ev.cme) continue;
        var cosA = dir.x * ev.dir.x + dir.y * ev.dir.y + dir.z * ev.dir.z;
        var ang = Math.acos(clamp(cosA, -1, 1));
        if (ang > ev.halfWidth * 1.15) continue;
        var reach = star.radius + ev.speed * (t - ev.t);
        var peakHere = stormPeakAt(p, ev, inv2, ang);
        if (peakHere < STORM_REACH_P) continue;
        if (reach < rKm) {
          /* On its way. Worth a warning once its light has reached you. */
          if (dtL >= 0) out.coming.push({ star: star, e: ev.e, eta: (rKm - reach) / ev.speed,
                                         peak: peakHere, id: ev.id, giant: ev.giant });
          continue;
        }
        var thick = Math.max(star.radius, (reach - star.radius) * ev.depth);
        var behind = reach - rKm;                // how far the front is past you
        if (behind > thick) continue;
        /* Front-loaded: the shock is the worst of it, and it eases off
         * through the body of the storm. */
        var f = peakHere * Math.exp(-behind / (0.3 * thick));
        out.storm += f;
        /* And which way it is blowing: straight out from its star. Summed
         * as a vector, in P, so two stars' storms at once push the way
         * their sum does (windOn, below). */
        out.wind.x += f * dir.x; out.wind.y += f * dir.y; out.wind.z += f * dir.z;
        out.storms.push({ star: star, e: ev.e, flux: f, id: ev.id, giant: ev.giant,
                          left: (thick - behind) / ev.speed });
      }
    }
  }

  /* ---- what it does to a ship ----------------------------------------------
   * applyDose(ship, exposure, dt, rnd): one step of the exposure above,
   * through the ship's filters and shield, into the people and the systems.
   * Returns what happened for main.js to say; touches nothing but the ship.
   *
   * The filters (combat.js MODULES, derived onto ship.filters by syncLegacy):
   *   uvbc  the canopy's UV-C/B coat: 99% of the burning end, and nothing
   *         else - it is clear glass to the eye.
   *   blue  photochromic UV-A/blue: darkens with the light, takes 92% of
   *         the glare. It is what makes a blue giant flyable by eye.
   *   hard  a high-Z laminate round the crew spaces: 85% of the hard X-ray
   *         and gamma, and 30% of a storm's secondaries. Not all of either -
   *         nothing short of metres of water stops all of it.
   *
   * A STORM AND A SHIELD. A charged-particle flux is what an energy shield
   * is actually good at, so it takes the storm and drains doing it - but a
   * fifth always gets through as secondaries (the shield's own field
   * scattering the particles into the hull), and once the shield is flat
   * all of it does. That fifth is what Astra meant by "even with
   * shielding": it doses the crew and knocks systems over, and a big storm
   * outlasts any shield on sale.
   *
   * Doses are Sv, held on the ship (pilot), on each crew record (p.dose) and
   * for the passengers as one figure (they share a cabin). They recover with
   * a fortnight's half-life - the body repairs what it can - so a run of
   * small exposures is forgiven and one big one is not. */
  var FILTER_CUT = { uvbc: 0.99, blue: 0.92, hard: 0.85 };
  var HARD_STORM_CUT = 0.3;          // the laminate's share of a storm's secondaries
  var SHIELD_LEAK = 0.2;             // a storm's share that any shield lets through
  var SHIELD_DRAIN_PER_P = 0.4;      // shield points a second, per P it holds off
  var P_SV_H = 0.1;                  // 1 P, unshielded, is 0.1 Sv/h
  var UPSET_PER_P = 0.0015;          // system upsets a second, per P that gets in
  var UPSET_PER_HARD = 0.0002;       // and per Sv/h of hard radiation that does
  var CREW_UV_SHARE = 0.3;           // the crew spaces are mostly not behind glass
  var CREW_LETHAL_SV = 4.5;          // times toughness (0.7-1.3): the LD50 without care
  var PAX_LETHAL_SV = 3;             // where passengers begin to die, and they go
  var PAX_SPREAD_SV = 3;             // over the next three sieverts
  var PILOT_LETHAL_SV = 8;           // the pilot's seat is the best-shielded place aboard
  var PILOT_WARN_SV = [0.25, 1, 2, 4, 6];
  var DOSE_HALF_LIFE = 15 * DAY;
  var UPSET_WEIGHT = { reactor: 1, drive: 1, shields: 1.2, weapons: 1, lifesupport: 0.8 };

  function filtersOf(ship) { return (ship && ship.filters) || {}; }

  /* What actually reaches each place aboard, from an exposure, before any
   * shield: the filters' work alone. Pure - the HUD reads it too. */
  function behindFilters(ship, ex) {
    var f = filtersOf(ship);
    return {
      glare: ex.glare * (f.blue ? 1 - FILTER_CUT.blue : 1),
      flareGlare: (ex.flareGlare || 0) * (f.blue ? 1 - FILTER_CUT.blue : 1),
      uv: ex.uv * (f.uvbc ? 1 - FILTER_CUT.uvbc : 1),
      hard: ex.hard * (f.hard ? 1 - FILTER_CUT.hard : 1),
      stormMul: f.hard ? 1 - HARD_STORM_CUT : 1
    };
  }

  function pickWeighted(w, rnd) {
    var total = 0, k;
    for (k in w) total += w[k];
    var x = rnd() * total;
    for (k in w) { x -= w[k]; if (x < 0) return k; }
    return 'reactor';
  }

  /* ---- BRACING, AND THE WIND (2026-12-21) ----------------------------------
   * Astra: "brace your ship with higher power to shields, and turn into the
   * wind to minimize course disturbance." Neither existed: a storm took the
   * same fifth through any shield however it was powered, and it pushed on
   * nothing at all.
   *
   * BRACING is the power board's shields channel (systems.js). More power
   * holds the field tighter to the hull: less of the storm scatters
   * through it, and there is less of it for the storm to push on. It is
   * shieldProtect, the number that already divides incoming fire - 1.28 at
   * four pips, 0.72 at none, and exactly 1 on a balanced board, so a ship
   * nobody has touched takes the fifth she always took.
   *
   * THE WIND is the storm's ram pressure on the field. A shield holding off
   * a charged-particle flux is a sail whether its owner wants one or not
   * (it is the same physics as a magnetic sail, which is a real proposal
   * for a spacecraft with no propellant), so a shielded ship in a storm is
   * pushed straight away from the star, harder the stronger the storm. How
   * hard also depends on how much field she shows it:
   *
   *   nose to the star   a quarter of the push. The field is drawn out
   *                      along the hull, so end-on it is a small target.
   *   tail to the star   half. The drive bells are the open end of the
   *                      field, and the storm gets a grip there.
   *   on the beam        all of it.
   *
   * and the shield's own load goes the same way, because what drains it is
   * the flux it has to turn, and that is the flux through the area it
   * shows. Nose-on, a shield holds four times the storm.
   *
   * A bare hull is a poor sail: most of a storm goes straight through it
   * (which is the dose), and what little it stops is a seventh of what a
   * field would. So dropping the shield does stop the drift - and lets
   * the whole storm into the crew. That trade is meant.
   *
   * THE SAME FOR EVERY HULL. A real force would go as the field's area over
   * the ship's mass, and measured off the models (Sim.hullBox) that ratio
   * runs 1.7 to 18 m^2 a tonne with a Capital at the kite end of it - an
   * accident of masses that were never chosen with area in mind. Until
   * they are, the push is the storm's and the attitude's and nothing
   * else's, which is also a rule a pilot can learn once.
   *
   * WIND_KMS2_PER_P was chosen from a distribution, not a feeling
   * (tools/measure-stormwind.cjs 30 30, doctrine 6). 751 storms over
   * 0.05 P crossed the habitable zones of 240 main-sequence stars in a
   * month each: peak 0.19 P at the median, 2.25 at the ninth decile,
   * 19.4 the worst; six hours inside at the median, 28 at the ninth
   * decile. What a push is proportional to is the storm summed over its
   * passage - 1,480 P.s at the median, 13,800 at the ninth decile,
   * 268,000 the worst. At 1 mm/s^2 a P that leaves a shielded ship,
   * beam-on on balanced pips, with
   *     1.5 m/s   from an ordinary storm      (0.4 with her nose to it)
   *     14 m/s    from one in ten             (3.5)
   *     103 m/s   from one in a hundred       (26)
   *     268 m/s   from the worst of the 751   (67)
   * and a 400 km parking orbit loses 2 km, 18 km and 355 km off its low
   * point to the first, second and last of those (a steady push from one
   * side pumps eccentricity by 1.5 dv/v): one storm of the 751 brings
   * that orbit down beam-on, none does with her nose to it - and that one
   * is a storm whose dose says leave long before its wind does. So an
   * ordinary storm is a correction burn and the turn is worth making,
   * which is what was asked for. A tenth of this (the first number tried)
   * left 0.15 m/s from an ordinary storm and nobody would have turned. */
  var WIND_KMS2_PER_P = 1e-6;        // km/s^2 per P on the beam: 1 mm/s^2
  var SAIL_NOSE = 0.25, SAIL_TAIL = 0.5, SAIL_BARE = 0.15;

  /* How much of herself a ship shows a wind coming from `from` (a unit
   * vector toward its source): 1 on the beam, down to SAIL_NOSE with her
   * nose on it. A ship with no attitude (a record, a test's bare object)
   * shows all of it, which is what every storm assumed before this. */
  function sailOf(ship, from) {
    var f = ship && ship.fwd;
    if (!f || !from) return 1;
    var c = clamp(f.x * from.x + f.y * from.y + f.z * from.z, -1, 1);
    return 1 - (1 - (c >= 0 ? SAIL_NOSE : SAIL_TAIL)) * c * c;
  }

  function shieldUp(ship) {
    var SS = global.ShipSystems;
    return !!(ship && ship.shield && (SS ? SS.shielded(ship) : ship.shieldHp > 0));
  }
  /* The shields channel's worth against a storm: 1 with the field down
   * (there is nothing to brace) and on a balanced board. */
  function braceOf(ship) {
    var SS = global.ShipSystems;
    return shieldUp(ship) && SS && SS.shieldProtect ? SS.shieldProtect(ship) : 1;
  }

  /* The storm wind on a ship, from an exposure: null in still space.
   *   P      the flux, and `dir` the way it blows (unit, out from the star)
   *   from   where to put the nose (unit, toward the star)
   *   sail   how much of herself she is showing it, SAIL_NOSE..1
   *   nose   the cosine between her nose and `from`: 1 is into the wind
   *   acc    what it does to her, km/s^2, a vector - for the caller to
   *          apply; this file moves nothing. `a` is its size. */
  function windOn(ship, ex) {
    var w = ex && ex.wind;
    if (!w || !ship) return null;
    var P = Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
    if (!(P > 1e-9)) return null;
    var dir = { x: w.x / P, y: w.y / P, z: w.z / P };
    var from = { x: -dir.x, y: -dir.y, z: -dir.z };
    var sail = sailOf(ship, from), up = shieldUp(ship), brace = braceOf(ship);
    var a = WIND_KMS2_PER_P * P * sail * (up ? 1 / brace : SAIL_BARE);
    var f = ship.fwd;
    return { P: P, dir: dir, from: from, sail: sail, shielded: up, brace: brace,
             nose: f ? clamp(f.x * from.x + f.y * from.y + f.z * from.z, -1, 1) : 0,
             a: a, acc: { x: dir.x * a, y: dir.y * a, z: dir.z * a } };
  }

  /* The rates aboard, assuming the shield holds - for the HUD, which wants
   * to say what you are taking now without spending anything. */
  function ratesFor(ship, ex) {
    if (!ex || !ship || ship.docked || ship.landed) return { glare: 0, flareGlare: 0, uv: 0, hard: 0, stormIn: 0, pilotRate: 0, crewRate: 0 };
    var b = behindFilters(ship, ex);
    var up = shieldUp(ship);
    var pen = (ex.storm || 0) * (up ? SHIELD_LEAK / braceOf(ship) : 1);
    var stormSv = pen * P_SV_H * b.stormMul;
    return { glare: b.glare, flareGlare: b.flareGlare, uv: b.uv, hard: b.hard, stormIn: pen,
             pilotRate: b.uv + b.hard + stormSv,
             crewRate: CREW_UV_SHARE * b.uv + b.hard + stormSv };
  }

  /* ---- WHERE THE INSTRUMENT STOPS (2026-12-24) ------------------------------
   * Filming the 1.9.0-a video beside Ishranen, the RAD line read
   * 56,560,058,323,242,048 Sv/h. The dose was not wrong: it is the hard
   * glow's inverse square carried down to a star twelve kilometres across,
   * and a real magnetar's is worse. A pilot in the seat is dead in the first
   * frame anywhere inside a hundredth of an AU, so nobody flying ever reads
   * it for long. The READING was wrong: no instrument has seventeen digits.
   * So the dose is left alone, to the last Sv, and the panel has a top.
   *
   * WHERE THE TOP IS, measured (doctrine 6): every magnetar and pulsar of
   * three galaxies, the worst moment of a year at its innermost world, on
   * the axis of a giant flare, is 2,500 Sv/h and 25,000 P. Four times that
   * is a number no place worth visiting ever needs, and at it the pilot has
   * three seconds to live. The two tops are one: 1 P is 0.1 Sv/h. */
  var RATE_TOP = 10000;              // Sv/h
  var FLUX_TOP = RATE_TOP / P_SV_H;  // P
  function offScale(rate) { return !(rate <= RATE_TOP); }
  function rateText(rate) {
    if (offScale(rate)) return 'OFF SCALE (OVER 10,000 Sv/h)';
    return rate < 0.01 ? (rate * 1000).toFixed(1) + ' mSv/h' : rate.toFixed(rate < 1 ? 3 : 1) + ' Sv/h';
  }
  function fluxText(P) {
    if (!(P <= FLUX_TOP)) return 'over 100,000 P';
    return P.toFixed(P < 1 ? 2 : 1) + ' P';
  }

  function applyDose(ship, ex, dt, rnd) {
    var out = { pilotRate: 0, crewRate: 0, stormIn: 0, held: 0, glare: 0,
                deaths: [], paxLost: 0, hits: [], crossed: 0, lethal: false };
    if (!ship || !(dt > 0)) return out;
    rnd = rnd || Math.random;
    var decay = Math.exp(-dt * Math.LN2 / DOSE_HALF_LIFE);
    var before = ship.dose || 0;
    ship.dose = before * decay;
    var crew = ship.crew || [];
    for (var c = 0; c < crew.length; c++) if (crew[c].dose) crew[c].dose *= decay;
    if (ship.paxDose) ship.paxDose = (ship.passengers || 0) > 0 ? ship.paxDose * decay : 0;
    /* Docked or landed, the port's mass is between you and the sky. */
    if (!ex || ship.docked || ship.landed) return out;

    var b = behindFilters(ship, ex);
    out.glare = b.glare;
    /* The storm, through the shield. Braced by the shields channel (the
     * leak), and loaded by how much of the field she shows the wind (the
     * drain): see BRACING, above. Both are exactly what they were for a
     * ship on a balanced board with no attitude to speak of. */
    var P = ex.storm || 0, pen = P;
    var SS = global.ShipSystems;
    if (P > 0 && shieldUp(ship)) {
      var leak = SHIELD_LEAK / braceOf(ship);
      var wnd = windOn(ship, ex);
      var held = P * (1 - leak);
      var drain = held * SHIELD_DRAIN_PER_P * (wnd ? wnd.sail : 1) * dt;
      var took = Math.min(ship.shieldHp, drain);
      ship.shieldHp -= took;
      /* What the shield could not pay for this step gets in with the leak. */
      var frac = drain > 0 ? took / drain : 1;
      pen = P * leak + held * (1 - frac);
      out.held = held * frac;
    }
    out.stormIn = pen;
    var stormSv = pen * P_SV_H * b.stormMul;
    out.pilotRate = b.uv + b.hard + stormSv;
    out.crewRate = CREW_UV_SHARE * b.uv + b.hard + stormSv;

    var hrs = dt / 3600;
    ship.dose += out.pilotRate * hrs;
    for (var i = crew.length - 1; i >= 0; i--) {
      var p = crew[i];
      p.dose = (p.dose || 0) + out.crewRate * hrs;
      var tough = SS && SS.toughness ? SS.toughness(p) : 1;
      if (p.dose >= CREW_LETHAL_SV * tough) { crew.splice(i, 1); out.deaths.push(p); }
    }
    if ((ship.passengers || 0) > 0) {
      ship.paxDose = (ship.paxDose || 0) + out.crewRate * hrs;
      /* Not a cliff: past PAX_LETHAL_SV they die at a rate that rises over
       * the next PAX_SPREAD_SV, one at a time, the frailest first. Live
       * dice, like the dust in systems.js - nothing here is revisitable. */
      var over = (ship.paxDose - PAX_LETHAL_SV) / PAX_SPREAD_SV;
      if (over > 0) {
        var lam = ship.passengers * Math.min(1, over) * dt / (6 * 3600);
        while (ship.passengers > 0 && lam > 0 && rnd() < 1 - Math.exp(-lam)) {
          ship.passengers -= 1; out.paxLost += 1; lam -= 1;
        }
      }
    }
    /* Upsets: a particle through a chip flips it, and enough of them take a
     * system down. Small knocks, often, rather than one big one. */
    var lamU = (UPSET_PER_P * pen + UPSET_PER_HARD * b.hard) * dt;
    if (SS && lamU > 0) {
      var n = 0;
      while (n < 3 && rnd() < 1 - Math.exp(-lamU)) {
        var hit = SS.damage(ship, pickWeighted(UPSET_WEIGHT, rnd), 0.04 + 0.12 * rnd());
        hit.cause = 'radiation';
        out.hits.push(hit);
        lamU -= 1; n++;
        if (lamU <= 0) break;
      }
    }
    /* The pilot's thresholds, for main.js to voice once each on the way up. */
    for (var w = 0; w < PILOT_WARN_SV.length; w++) {
      if (before < PILOT_WARN_SV[w] && ship.dose >= PILOT_WARN_SV[w]) out.crossed = PILOT_WARN_SV[w];
    }
    out.lethal = ship.dose >= PILOT_LETHAL_SV;
    return out;
  }

  /* ---- star-facing summaries, for the chart, the wiki and the SYSTEM page -- */
  var KIND_NAMES = { main: null, magnetar: 'Magnetar', pulsar: 'Pulsar', whitedwarf: 'White dwarf',
                     bluegiant: 'B star', giant: 'Red giant' };
  function describe(star, seed) {
    var p = profile(star, seed);
    if (!p) return null;
    var a = p.activity;
    var word = p.kind === 'magnetar' ? 'magnetar - violent'
             : p.kind === 'pulsar' ? 'no loops - a hard glow and a wind'
             : a >= 0.9 ? 'flare star - saturated'
             : a >= 0.6 ? 'active'
             : a >= 0.25 ? 'moderate'
             : a >= 0.1 ? 'quiet' : 'still';
    var conv = p.kind === 'giant' ? 'most of the way down'
             : p.kind !== 'main' ? (p.kind === 'magnetar' || p.kind === 'pulsar' ? 'none - a crust, not an envelope' : 'none to speak of')
             : p.conv >= 0.999 ? 'all the way through'
             : p.conv >= 0.02 ? 'outer ' + Math.round(p.conv * 100) + '%'
             : 'a skin - no dynamo';
    var fr = p.bands;
    return {
      kind: p.kind, name: KIND_NAMES[p.kind], activity: a, word: word, convection: conv,
      rotation: p.rotDays < 1 / 24 ? (p.rotDays * DAY).toFixed(1) + ' s' : p.rotDays < 2 ? (p.rotDays * 24).toFixed(1) + ' h' : p.rotDays.toFixed(1) + ' d',
      uvShare: fr.uvb + fr.uvc, blueShare: fr.blue + fr.uva,
      bigPerDay: p.bigPerDay, spots: p.spots,
      /* Which filters this star asks for, in words, for the SYSTEM page. */
      wants: wantsFilters(p)
    };
  }
  function wantsFilters(p) {
    var w = [];
    if (p.bands.uvb + p.bands.uvc + p.chromo > 0.08 || p.kind === 'whitedwarf' || p.kind === 'bluegiant') w.push('uvbc');
    if (p.bands.blue + p.bands.uva > 0.3 || p.kind === 'bluegiant') w.push('blue');
    if (p.hardBase > 0.01 || p.kind === 'magnetar' || p.kind === 'pulsar') w.push('hard');
    return w;
  }

  var Stellar = {
    AU_KM: AU_KM, C_KMS: C_KMS, FINE_S: FINE_S, BIG_S: BIG_S,
    MAGNETAR_VIS_KM: MAGNETAR_VIS_KM, RX_SAT: RX_SAT, RO_SAT: RO_SAT,
    GLARE_K: GLARE_K, UV_K: UV_K,
    profile: profile, describe: describe, wantsFilters: wantsFilters,
    bandFractions: bandFractions, planckFrac: planckFrac,
    convectionDepth: convectionDepth, turnoverDays: turnoverDays,
    xrayRatio: xrayRatio, activityOf: activityOf,
    loopsAt: loopsAt, loopShape: loopShape, visibleLoops: visibleLoops,
    bigBucket: bigBucket, fineBucket: fineBucket,
    exposureAt: exposureAt, starToWorld: starToWorld, spinAngle: spinAngle,
    canopyGlare: canopyGlare, GLARE_VEIL_FROM: GLARE_VEIL_FROM, GLARE_VEIL_MAX: GLARE_VEIL_MAX,
    drawnRadius: drawnRadius, visual: visual, KIND_OF: KIND_OF, kindOf: kindOf,
    MAG_HARD_K: MAG_HARD_K, MAG_ARRIVE_REL: MAG_ARRIVE_REL,
    applyDose: applyDose, behindFilters: behindFilters, ratesFor: ratesFor,
    RATE_TOP: RATE_TOP, FLUX_TOP: FLUX_TOP, offScale: offScale, rateText: rateText, fluxText: fluxText,
    /* the wind-up, the forecast, bracing and the wind (2026-12-21) */
    windupS: windupS, maxWindupS: maxWindupS, regionOf: regionOf, regionsAt: regionsAt, flashesAt: flashesAt,
    forecastAt: forecastAt, flareClass: flareClass, eruptOdds: eruptOdds, stormPeakAt: stormPeakAt,
    latLonDir: latLonDir, STRAIN_FLOOR: STRAIN_FLOOR, STORM_REACH_P: STORM_REACH_P,
    windOn: windOn, sailOf: sailOf, braceOf: braceOf,
    WIND_KMS2_PER_P: WIND_KMS2_PER_P, SAIL_NOSE: SAIL_NOSE, SAIL_TAIL: SAIL_TAIL, SAIL_BARE: SAIL_BARE,
    SHIELD_DRAIN_PER_P: SHIELD_DRAIN_PER_P,
    FILTER_CUT: FILTER_CUT, SHIELD_LEAK: SHIELD_LEAK, P_SV_H: P_SV_H,
    CREW_LETHAL_SV: CREW_LETHAL_SV, PAX_LETHAL_SV: PAX_LETHAL_SV,
    PILOT_LETHAL_SV: PILOT_LETHAL_SV, PILOT_WARN_SV: PILOT_WARN_SV,
    CREW_LETHAL_SV: CREW_LETHAL_SV, SHIELD_LEAK: SHIELD_LEAK, P_SV_H: P_SV_H,
    DOSE_HALF_LIFE: DOSE_HALF_LIFE
  };

  global.Stellar = Stellar;
  if (typeof module !== 'undefined' && module.exports) module.exports = Stellar;
})(typeof window !== 'undefined' ? window : globalThis);
