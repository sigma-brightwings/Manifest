/* model.js — the star model behind the granulation prototype.
 *
 * Everything the shader needs is derived here from the same four numbers
 * Manifest already gives a star (class, mass, temperature, colour), plus
 * one new one, age. Ported verbatim where the game has an answer
 * (RNG, starPreview, the class table, R = M^0.8), approximate where it does
 * not (evolution with age, granule size, activity). */
(function (global) {
  'use strict';

  /* ---- ported from src/rng.js, unchanged ---- */
  function hashString(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function RNG(seed) {
    this.seed = (typeof seed === 'string') ? hashString(seed) : (seed >>> 0);
    this._next = mulberry32(this.seed);
  }
  RNG.prototype.next = function () { return this._next(); };
  RNG.prototype.range = function (lo, hi) { return lo + (hi - lo) * this._next(); };
  RNG.prototype.int = function (lo, hi) { return lo + Math.floor(this._next() * (hi - lo + 1)); };
  RNG.prototype.pick = function (arr) { return arr[this.int(0, arr.length - 1)]; };
  RNG.prototype.chance = function (p) { return this._next() < p; };
  RNG.prototype.fork = function (label) { return new RNG(hashString(label + '|' + this.seed)); };

  /* ---- ported from src/generate.js, unchanged ---- */
  var R_SUN = 696340;          // km
  var STAR_CLASSES = [
    { cls: 'M', w: 40, mass: [0.20, 0.50], temp: [2800, 3700], color: '#ff7a52' },
    { cls: 'K', w: 24, mass: [0.55, 0.85], temp: [3900, 5200], color: '#ffb26b' },
    { cls: 'G', w: 18, mass: [0.90, 1.10], temp: [5300, 5900], color: '#fff3c4' },
    { cls: 'F', w: 12, mass: [1.10, 1.55], temp: [6100, 7200], color: '#ffffff' },
    { cls: 'A', w: 6,  mass: [1.70, 2.40], temp: [7600, 9800], color: '#cfe0ff' }
  ];
  /* Not in the game: only reachable from the mass slider, and labelled so. */
  var BEYOND = { cls: 'B', mass: [2.6, 8.0], temp: [10500, 21000], color: '#aabfff' };
  var SYL_A = ['ka', 've', 'thal', 'or', 'sy', 'mir', 'dra', 'ael', 'no', 'zu',
               'per', 'lin', 'gor', 'ta', 'ish', 'bel', 'cy', 'rho', 'un', 'sef'];
  var SYL_B = ['ran', 'dor', 'is', 'aq', 'ven', 'tar', 'eth', 'ul', 'ora', 'ynx',
               'ame', 'ost', 'ira', 'uun', 'ex', 'olm', 'ade', 'ysh'];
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
  function starPreview(seed) {
    var sr = new RNG(seed).fork('star');
    var klass = weightedPick(sr, STAR_CLASSES);
    var massSol = sr.range(klass.mass[0], klass.mass[1]);
    var name = makeName(sr);
    var temp = Math.round(sr.range(klass.temp[0], klass.temp[1]));
    return {
      seed: seed, name: name, cls: klass.cls, color: klass.color,
      massSol: massSol, luminosity: Math.pow(massSol, 3.5),
      radius: R_SUN * Math.pow(massSol, 0.8), temp: temp
    };
  }
  function classForMass(m) {
    if (m > 2.5) return BEYOND;
    for (var i = STAR_CLASSES.length - 1; i >= 0; i--) if (m >= STAR_CLASSES[i].mass[0] * 0.98) return STAR_CLASSES[i];
    return STAR_CLASSES[0];
  }

  /* ---- new: what the prototype adds ---- */

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return a + (b - a) * t; }

  /* Main-sequence lifetime, Gyr. The textbook scaling; good to a factor of
   * two either way, which is fine for choosing what a star looks like. */
  function lifetimeGyr(m) { return 10 * Math.pow(m, -2.5); }

  /* Radius and temperature through life, as factors. f is age over
   * main-sequence lifetime: 0 a newborn star, 1 core hydrogen gone.
   * Normalised so f = 0.5 returns exactly what the game draws today, so a
   * star at "default age" is the game's star to the kilometre. */
  function rawR(f) { return 0.86 + 0.54 * Math.pow(Math.max(f, 0), 1.4); }
  function rawT(f) { return 1 + 0.03 * (f - 0.5); }

  /* Past the main sequence, f runs 1 .. 1.15: subgiant, then up the red
   * giant branch. Compressed in f because it is fast (about 10% of a life). */
  var POST = 0.15;

  function evolve(m, tGame, f) {
    var rGame = R_SUN * Math.pow(m, 0.8);
    /* Fully convective dwarfs barely change size over their whole life. */
    var k = smooth(0.3, 0.8, m);
    var msF = Math.min(f, 1);
    var rMs = rGame * (1 + k * (rawR(msF) / rawR(0.5) - 1));
    var tMs = tGame * rawT(msF) / rawT(0.5);
    if (f <= 1) return { R: rMs, T: tMs, post: 0 };
    var g = clamp((f - 1) / POST, 0, 1);
    var R = rMs * Math.exp(Math.log(90) * Math.pow(g, 1.6));
    var T = mix(tMs, 4900, smooth(0, 0.35, g));
    T = mix(T, 3600, smooth(0.35, 1, g));
    return { R: R, T: T, post: g };
  }

  var G_SUN_LOG = 4.438;

  /* Everything the page and the shader need, from the five inputs. */
  /* White dwarfs and neutron stars: what is left after a star dies. Their
   * size comes from degeneracy pressure, not from burning, so they get
   * their own branch. Temperatures and (for neutron stars) spin period are
   * inputs; there is no main-sequence age. */
  function deriveCompact(s) {
    var m = s.mass, T = s.temp, R, gRel, out;
    if (s.compact === 'wd') {
      /* Nauenberg's mass-radius relation, scaled to 0.0126 Rsun at 0.6 Msun. */
      var f = function (mm) { return Math.pow(mm, -1 / 3) * Math.sqrt(Math.max(0.02, 1 - Math.pow(mm / 1.44, 4 / 3))); };
      R = 0.0126 * R_SUN * f(m) / f(0.6);
      gRel = m / Math.pow(R / R_SUN, 2);
      /* Below ~12,000-14,000 K the hydrogen layer of a DA white dwarf starts
       * convecting: cells of a few hundred metres, contrast of a percent. */
      var conv = 1 - smooth(11000, 14000, T);
      var D = 1300 * (T / 5772) / gRel;
      var coolGyr = Math.pow(T / 8000, -2.4);
      out = { kind: 'wd', R: R, T: T, gRel: gRel, D: D, granN: R / D, supN: 0, amp: 0.012 * conv + 0.001, conv: conv,
              tau: 480 * (D / 1300) / Math.pow(T / 5772, 1.5), act: 0, Prot: 2 / 24, ageGyr: coolGyr, u: 2.953 * m / R,
              stage: 'White dwarf, cooling for ~' + (coolGyr < 1 ? (coolGyr * 1000).toFixed(0) + ' Myr' : coolGyr.toFixed(1) + ' Gyr') };
    } else {
      R = 12.0 - 0.6 * (m - 1.4);                       // km; a stiffish equation of state
      gRel = m / Math.pow(R / R_SUN, 2);
      var u = 2.953 * m / R;                            // rs / R
      out = { kind: 'ns', R: R, T: T, gRel: gRel, D: 1, granN: 0, supN: 0, amp: 0, conv: 0, tau: 1, act: 0,
              Prot: s.period / 86400, ageGyr: 0, u: u,
              stage: 'Neutron star' + (s.period < 0.02 ? ', millisecond pulsar' : ', pulsar') };
    }
    out.Rs = R / R_SUN; out.logg = G_SUN_LOG + Math.log10(gRel);
    out.L = out.Rs * out.Rs * Math.pow(T / 5772, 4); out.tMS = 0; out.f = 0; out.fMax = 1;
    out.DS = 0; out.tauS = 1e9; out.vEq = 2 * Math.PI * R / (out.Prot * 86400);
    out.chromoH = 0.003; out.spotBand = [0, 1]; out.spotK = 1; out.post = 0; out.compact = out.kind;
    return out;
  }

  function derive(s) {
    if (s.compact) return deriveCompact(s);
    var m = s.mass;
    var tMS = lifetimeGyr(m);
    var fMax = Math.min(1 + POST, 13.8 / tMS);
    var f = Math.min(s.ageFrac, fMax);
    var ev = evolve(m, s.temp, f);
    var R = ev.R, T = ev.T;
    /* The game already knows its star's size and temperature, and every
     * other system's planets are placed by them, so it hands them in. */
    if (s.R) R = s.R;
    if (s.Tfix) T = s.Tfix;
    var Rs = R / R_SUN;
    var gRel = m / (Rs * Rs);
    var ageGyr = f * tMS;

    /* Granule size follows the pressure scale height, H ∝ T / g: the
     * Sun's are about 1,300 km across; a giant's can be a fifth of the
     * star. */
    var D = 1300 * (T / 5772) / gRel;
    var DS = D * 23;                     // supergranules, ~30,000 km on the Sun

    /* How hard the convection shows. Rises with temperature to the F
     * stars, then collapses: above about 7,500 K the outer layers carry
     * heat by radiation and the surface goes nearly smooth. */
    var amp = 0.045 * Math.pow(T / 5772, 1.3) * (1 - smooth(6900, 8200, T)) * Math.pow(gRel, -0.04) + 0.002;
    amp = clamp(amp, 0.002, 0.12);
    var conv = 1 - smooth(6900, 8200, T);          // 0 = no convective envelope

    /* Granule lifetime: size over overturning speed. Sun: about 8 minutes. */
    var vRel = Math.pow(T / 5772, 1.5);
    var tau = 480 * (D / 1300) / vRel;
    var tauS = tau * 180;                          // supergranules, ~a day

    /* Magnetic activity falls with age (Skumanich, t^-0.5 in rotation,
     * steeper in activity), needs a convective envelope, and is fiercest in
     * cool dwarfs. 0..1; the Sun today is about 0.15. */
    var env = 1 - smooth(6300, 7200, T);
    var act = env * clamp(0.18 * Math.pow(Math.max(ageGyr, 0.05) / 4.6, -0.7), 0, 1) *
              (1 + 1.5 * (1 - smooth(3200, 4800, T)));
    if (ev.post > 0) act *= mix(0.5, 0.15, ev.post);
    act = clamp(act, 0, 1);

    /* Rotation: spun down by age on the main sequence, fast for hot stars
     * with no wind to brake them, and slowed by R^2 once a giant swells. */
    var Prot;
    if (T < 6200) Prot = 25 * Math.sqrt(Math.max(ageGyr, 0.1) / 4.6) * (5772 / T);
    else Prot = mix(10, 1.5, smooth(6200, 8000, T));
    if (ev.post > 0) {
      var rEnd = evolve(m, s.temp, 1).R;
      Prot *= Math.pow(R / rEnd, 2);
    }
    var vEq = 2 * Math.PI * R / (Prot * 86400);

    var chromoH = clamp(8000 * (T / 5772) / Math.pow(gRel, 0.6) / R, 0.003, 0.08);
    /* Starspots are cooler by less on cooler stars: ~250 K on an M dwarf,
     * ~1,900 K on the Sun (Berdyugina 2005). */
    var spotK = 1 - mix(250, 1900, smooth(3000, 6000, T)) / T;
    var spotBand = T > 4500 ? [Math.sin(6 * Math.PI / 180), Math.sin(38 * Math.PI / 180)] : [0, 1];

    var stage;
    if (f < 1) stage = 'Main sequence, ' + Math.round(f * 100) + '% through';
    else if (ev.post < 0.3) stage = 'Subgiant';
    else stage = 'Red giant branch';

    return {
      R: R, Rs: Rs, T: T, gRel: gRel, logg: G_SUN_LOG + Math.log10(gRel),
      L: Rs * Rs * Math.pow(T / 5772, 4), Lgame: Math.pow(m, 3.5),
      ageGyr: ageGyr, tMS: tMS, f: f, fMax: fMax, stage: stage,
      D: D, DS: DS, granN: R / D, supN: (R / DS) > 2 ? R / DS : 0,
      amp: amp, conv: conv, tau: tau, tauS: tauS, act: act,
      Prot: Prot, vEq: vEq, chromoH: chromoH, spotBand: spotBand, spotK: spotK, post: ev.post
    };
  }

  /* A star from a seed, exactly as the game makes it, plus the two new
   * draws this feature would need, each in its OWN forked substream so no
   * existing star, planet or name moves (CLAUDE.md doctrine 2). */
  function starFromSeed(seed) {
    var p = starPreview(seed);
    var tMS = lifetimeGyr(p.massSol);
    var ar = new RNG(seed).fork('star-age');
    /* Kept on the main sequence: the game's radii and habitable zones
     * assume it, and a seeded giant would move every planet's climate. */
    var hi = Math.min(tMS * 0.95, 13.2);
    var ageGyr = 0.3 + ar.next() * (hi - 0.3);
    var k = classForMass(p.massSol);
    var tFrac = (p.temp - k.temp[0]) / (k.temp[1] - k.temp[0]);
    var sf = new RNG(seed).fork('star-surface');
    var feh = metalFromSeed(seed, ageGyr), iso = isotopesFromSeed(seed, ageGyr), fos = fossilFromSeed(seed);
    return {
      name: p.name, cls: p.cls, color: p.color, mass: p.massSol, temp: p.temp,
      tFrac: tFrac, ageFrac: ageGyr / tMS, inGame: true,
      surface: [sf.next() * 1000, sf.next() * 1000, sf.next() * 1000],
      gameRadius: p.radius, feh: feh, iso: iso, fossil: fos
    };
  }

  /* The game paints a star by its class. A giant has cooled out of its
   * class, so past the main sequence pick the class whose temperatures it
   * now has instead (nearest, if it sits in a gap). */
  function colorForTemp(T) { return classForTemp(T).color; }
  function classForTemp(T) {
    if (T > 9800) return BEYOND;
    var best = STAR_CLASSES[0], bd = 1e9;
    for (var i = 0; i < STAR_CLASSES.length; i++) {
      var k = STAR_CLASSES[i];
      var d = T < k.temp[0] ? k.temp[0] - T : (T > k.temp[1] ? T - k.temp[1] : 0);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  function tempFor(m, tFrac) {
    var k = classForMass(m);
    return Math.round(k.temp[0] + (k.temp[1] - k.temp[0]) * clamp(tFrac, 0, 1));
  }


  /* ---- prominences and loops ------------------------------------------
   * Built once per star from its own forked substream ('star-loops'), then
   * moved every frame by loopTexture(). Two kinds:
   *   kind 1  PROMINENCE: a tall, thick, twisted arch of cool plasma held up
   *           by the field, 50,000 km or more on the Sun. Spread evenly in
   *           longitude so one is usually near the edge of the star. Some
   *           erupt at the end of their life: they rise, swell and fade.
   *   kind 0  ACTIVE-REGION LOOP: thin twisted coils in arcades over the
   *           spotted belts, more of them the more active the star.
   * Stars with no convective envelope (A, B) have no dynamo to make either. */
  var LOOP_MAX = 16, LOOP_SEG = 12, LOOP_W = LOOP_SEG + 1 + 3;   // points, then bound, props, props2

  function unit(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function crs(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function onSphere(lat, lon) { return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]; }

  function buildLoops(seedNum, d) {
    var out = [];
    if (d.conv < 0.1) return out;
    var r = new RNG(seedNum >>> 0).fork('star-loops');
    var R = d.R;                                         // km
    var scale = Math.min(1.6, Math.max(0.6, 696340 / R)); // a fixed size in km reads bigger on a small star, within reason
    var nP = Math.min(7, 4 + Math.round(d.act * 5));
    var off = r.next() * Math.PI * 2;
    for (var i = 0; i < nP && out.length < LOOP_MAX; i++) {
      var lat = (r.next() < 0.5 ? -1 : 1) * (0.15 + r.next() * 0.85);
      var lon = off + i * 2 * Math.PI / nP + (r.next() - 0.5) * 0.6;
      var c = onSphere(lat, lon), az = r.next() * Math.PI;
      var span = (0.12 + r.next() * 0.18) * scale * 0.5;
      out.push({ kind: 1, reg: -1, c: c, az: az, span: span,
        h: (0.045 + r.next() * 0.07) * scale, w: (0.011 + r.next() * 0.01) * scale,
        twist: 1.5 + r.next() * 2.5, kinkTurns: 1 + r.next() * 1.5, kink: 0.12 + r.next() * 0.12,
        life: (5 + r.next() * 8) * 3600, ph: r.next(), erupt: r.next() < 0.45,
        spin: (8 + r.next() * 12) * 60 * (r.next() < 0.5 ? -1 : 1), flow: r.next() < 0.5 ? -1 : 1,
        bright: 0.8 + r.next() * 0.4, id: r.next() });
    }
    var nReg = Math.min(3, Math.round(d.act * 7));
    for (var g = 0; g < nReg; g++) {
      var bandLo = Math.asin(d.spotBand[0]), bandHi = Math.asin(d.spotBand[1]);
      var rl = (r.next() < 0.5 ? -1 : 1) * (bandLo + r.next() * (bandHi - bandLo));
      var rc = onSphere(rl, r.next() * Math.PI * 2), raz = r.next() * Math.PI;
      var n = 3 + Math.floor(r.next() * 2);
      for (var k = 0; k < n && out.length < LOOP_MAX; k++) {
        /* arcade: loops side by side along the region's axis */
        var e = unit(crs(rc, [0.3, 1, 0.1])), f = crs(rc, e);
        var along = (k - (n - 1) / 2) * 0.018 * scale;
        var ax = [e[0] * Math.cos(raz) + f[0] * Math.sin(raz), e[1] * Math.cos(raz) + f[1] * Math.sin(raz), e[2] * Math.cos(raz) + f[2] * Math.sin(raz)];
        var cc = unit([rc[0] + ax[0] * along, rc[1] + ax[1] * along, rc[2] + ax[2] * along]);
        out.push({ kind: 0, reg: g, k: k, nk: n, c: cc, az: raz + Math.PI / 2 + (r.next() - 0.5) * 0.4, span: (0.025 + r.next() * 0.03) * scale,
          h: (0.018 + r.next() * 0.03) * scale, w: (0.0032 + r.next() * 0.002) * scale,
          twist: 2 + r.next() * 3, kinkTurns: 1 + r.next(), kink: 0.08 + r.next() * 0.1,
          life: (1 + r.next() * 3) * 3600, ph: r.next(), erupt: false,
          spin: (3 + r.next() * 6) * 60 * (r.next() < 0.5 ? -1 : 1), flow: r.next() < 0.5 ? -1 : 1,
          bright: 0.7 + r.next() * 0.5, id: r.next() });
      }
    }
    out.regions = buildRegions(seedNum, d, out);
    return out;
  }

  /* ---- WINDING AND FLARES (1.8.2) --------------------------------------
   * A star does not turn as one piece. Its equator laps its poles (the
   * Sun's equator turns in 25 days, its poles in about 34), and the field
   * threading the gas is frozen into it, so every loop whose feet sit at
   * different latitudes is dragged sideways, foot against foot. Under it,
   * convection shuffles the feet and twists each flux tube about itself.
   * An active region's arcade therefore starts out as neat loops standing
   * across the line between its two polarities and, over hours to days,
   * is sheared until the loops lie almost along that line, wound up and
   * kinking: a tangled mess holding far more energy than it needs.
   *
   * When the shear passes what the field can hold, it reconnects in
   * minutes. That is a flare: the stored energy dumped at once, a flash in
   * X-rays, two bright ribbons where the loops' feet meet the surface, and
   * hot new loops that cool and drain over the next hours. In the bigger
   * ones the twisted rope over the arcade is thrown off into space, a
   * coronal mass ejection. The field left behind is relaxed, and the
   * winding starts again from nothing.
   *
   * Every number here is a pure function of the star and the clock: a
   * region's n-th cycle has the same strength, the same flare and the same
   * CME every time you come back to it. Draws come from their own fork,
   * 'star-flares', so the loops themselves are exactly what they were. */

  /* Differential rotation, alpha in Omega(lat) = Omega_eq (1 - alpha sin^2 lat).
   * About 0.2 on the Sun; weaker in the cool, fully convective dwarfs, and
   * almost none in a star with no convective envelope. */
  function diffAlpha(d) {
    if (d.compact) return 0;
    var a = mix(0.03, 0.22, smooth(3200, 6200, d.T)) * d.conv + 0.01;
    return d.post > 0 ? a * 0.6 : a;
  }

  /* A cheap integer hash to 0..1, the same in every browser. */
  function h01(a, b) {
    var h = Math.imul((a | 0) ^ Math.imul(b | 0, 0x27d4eb2d), 0x9e3779b1);
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function buildRegions(seedNum, d, loops) {
    var regs = [], r = new RNG(seedNum >>> 0).fork('star-flares');
    var Oeq = 2 * Math.PI / (d.Prot * 86400), al = diffAlpha(d);
    var nReg = 0;
    for (var i = 0; i < loops.length; i++) if (loops[i].kind === 0) nReg = Math.max(nReg, loops[i].reg + 1);
    for (var g = 0; g < nReg; g++) {
      var mine = loops.filter(function (L) { return L.kind === 0 && L.reg === g; });
      var c = [0, 0, 0];
      mine.forEach(function (L) { c[0] += L.c[0]; c[1] += L.c[1]; c[2] += L.c[2]; });
      c = unit(c);
      var lat = Math.asin(clamp(c[1], -1, 1));
      /* Winding rate: the shear differential rotation puts across the
       * region's few degrees of latitude, plus the twist the convection
       * underneath feeds in, which is far the larger and grows with
       * activity. A Sun-like region flares about once a day; a young
       * flare star's every few hours. */
      var rDR = Oeq * 2 * al * Math.abs(Math.sin(lat) * Math.cos(lat)) * 0.05;
      var rTw = 2 * Math.PI * (0.3 + 2.5 * d.act) / 86400 * (0.7 + 0.6 * r.next());
      var Tc = clamp(2.5 / (rDR + rTw), 2 * 3600, 5 * 86400);
      regs.push({ c: c, lat: lat, Tc: Tc, ph: r.next(), seed: Math.floor(r.next() * 2147483647),
                  hemi: lat >= 0 ? 1 : -1, act: d.act, size: mine.length, mid: Math.floor((mine.length - 1) / 2),
                  Oeq: Oeq, al: al });
    }
    return regs;
  }

  var U_FLARE = 0.86;                                  // where in its cycle a region lets go

  /* Where region `reg` is in its winding at star time T (s). */
  function regionState(reg, T) {
    var x = T / reg.Tc + reg.ph, n = Math.floor(x), u = x - n;
    var k1 = h01(n, reg.seed), k2 = h01(n, reg.seed ^ 0x5bd1e995), k3 = h01(n, reg.seed ^ 0x1b873593);
    var theta = 1.5 + 2.5 * k1;                        // radians of shear this cycle stores
    /* Flare size on the GOES scale, log10 of watts per square metre at
     * Earth's distance. A power law: most are small, a few are huge.
     * C is -6, M is -5, X is -4. More active stars sit higher. */
    var logF = -6.3 + 1.5 * reg.act + 0.25 * (theta - 2.75) - 0.9 * Math.log10(Math.max(1e-4, k2));
    logF = Math.min(logF, -2.5);
    var Df = clamp(900 * Math.pow(10, 0.35 * (logF + 6)), 300, 4 * 3600);   // seconds, impulsive + decay
    var fd = Math.min(0.1, Df / reg.Tc);
    var cme = k3 < clamp(0.08 + 0.3 * (logF + 6), 0.04, 0.95);
    var S, F = 0, post = 0, e = 0, phase;
    if (u < U_FLARE) {
      S = theta * Math.pow(u / U_FLARE, 1.3); phase = 'winding';
    } else if (u < U_FLARE + fd) {
      e = (u - U_FLARE) / fd;
      /* A fast rise (a tenth of the flare) and a slower decay. */
      F = e < 0.1 ? e / 0.1 : Math.exp(-(e - 0.1) / 0.28);
      S = theta * (1 - 0.7 * smooth(0, 0.4, e)); phase = 'flare';
      post = smooth(0.05, 0.5, e);
    } else {
      e = (u - U_FLARE - fd) / (1 - U_FLARE - fd);
      S = 0.3 * theta * (1 - smooth(0, 1, e)); phase = 'relaxing';
      post = 1 - smooth(0, 1, e);
    }
    var amp = clamp(0.6 + 0.45 * (logF + 6), 0.3, 3);
    var tStart = (n + U_FLARE - reg.ph) * reg.Tc;
    if (u >= U_FLARE) tStart += reg.Tc;                // the next one
    return { n: n, u: u, theta: theta, S: S, F: F * amp, post: post * amp, logF: logF, cme: cme,
             e: e, phase: phase, fd: fd, tNext: tStart, Df: Df, amp: amp };
  }

  function flareClass(logF) {
    var L = ['A', 'B', 'C', 'M', 'X'];
    var i = Math.max(0, Math.floor(logF + 8)), m = Math.pow(10, logF + 8 - i);
    if (i < 4 && m >= 9.95) { i++; m = 1; }
    if (i >= 4) return 'X' + (m * Math.pow(10, i - 4)).toFixed(m * Math.pow(10, i - 4) < 9.95 ? 1 : 0);
    return L[i] + m.toFixed(1);
  }

  /* Turn p about the star's pole by angle a. The star itself turns the
   * other way: a point fixed in space has body coordinates spinY(p, +spin),
   * so anything turning slower than the equator moves by +a in this sense. */
  function spinY(p, a) { var c = Math.cos(a), s = Math.sin(a); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; }

  /* Points of every loop at star time T (s), packed for a float texture:
   * one row per loop, LOOP_SEG+1 points, then [bound centre, radius],
   * [half-width, twist turns, brightness, kind], [strand phase, id, flow, 0]. */

  function staticLoop(L, T, buf, o) {
    var pts = [], j, cx = 0, cy = 0, cz = 0;
    if (L.kind === 2) {
      var th0 = Math.asin(Math.sqrt(1 / L.Ls));
      for (j = 0; j <= LOOP_SEG; j++) {
        var th = th0 + (Math.PI - 2 * th0) * j / LOOP_SEG;
        var r = L.Ls * Math.sin(th) * Math.sin(th);
        pts.push([r * (Math.cos(th) * L.m[0] + Math.sin(th) * L.dir[0]), r * (Math.cos(th) * L.m[1] + Math.sin(th) * L.dir[1]), r * (Math.cos(th) * L.m[2] + Math.sin(th) * L.dir[2])]);
      }
    } else {
      /* a cloud: a short fat arc along the magnetic equator */
      var c = L.center, rr = Math.hypot(c[0], c[1], c[2]), cu = [c[0] / rr, c[1] / rr, c[2] / rr];
      var tg = unit(crs(L.m, cu));
      for (j = 0; j <= LOOP_SEG; j++) {
        var a = (j / LOOP_SEG - 0.5) * 0.7;
        pts.push([rr * (cu[0] * Math.cos(a) + tg[0] * Math.sin(a)), rr * (cu[1] * Math.cos(a) + tg[1] * Math.sin(a)), rr * (cu[2] * Math.cos(a) + tg[2] * Math.sin(a))]);
      }
    }
    for (j = 0; j <= LOOP_SEG; j++) { buf[o + j * 4] = pts[j][0]; buf[o + j * 4 + 1] = pts[j][1]; buf[o + j * 4 + 2] = pts[j][2]; cx += pts[j][0]; cy += pts[j][1]; cz += pts[j][2]; }
    var n1 = LOOP_SEG + 1; cx /= n1; cy /= n1; cz /= n1;
    var rad = 0;
    for (j = 0; j < n1; j++) rad = Math.max(rad, Math.hypot(pts[j][0] - cx, pts[j][1] - cy, pts[j][2] - cz));
    var b = o + n1 * 4;
    buf[b] = cx; buf[b + 1] = cy; buf[b + 2] = cz; buf[b + 3] = rad + L.w * 4;
    buf[b + 4] = L.w; buf[b + 5] = L.twist; buf[b + 6] = L.bright * (0.85 + 0.15 * Math.sin(T / 5000 + L.id * 9)); buf[b + 7] = L.kind;
    buf[b + 8] = (T / L.spin) % 4096; buf[b + 9] = L.id; buf[b + 10] = L.flow; buf[b + 11] = 0;
  }

  /* The flare kernels the shader lights on the surface: up to FL_MAX
   * points (star frame, unit sphere) with a strength, where the feet of a
   * flaring loop meet the surface. A row of them along an arcade is a
   * flare ribbon. */
  var FL_MAX = 16;
  /* THE FLASHES (2026-12-21): one point of light per flaring region, where
   * the kernels above are two per loop. `f` is [x, y, z, strength] each,
   * star frame, at the middle of the region's lit feet; `fn` how many.
   * The shader's flareFlash draws them. Separate from the kernels because
   * a flash's size must be the flare's, not the number of loops the region
   * happens to have - the first cut summed the kernels and a three-loop C5
   * came out the size an X3 should be. */
  var FLASH_MAX = 4;
  function flareBuf() {
    return { k: new Float32Array(FL_MAX * 4), n: 0, sum: 0, now: [], cmes: 0,
             f: new Float32Array(FLASH_MAX * 4), fn: 0 };
  }
  /* How bright a flare's flash is at its peak, from its class: 1 for an
   * M1, and half a decade for every decade of flux - C1 0.32, X1 3.2,
   * X10 10 (held at 8). Compressed on purpose: the real range is ten
   * thousand to one and a screen has about a hundred. */
  function flashPeak(logF) { return clamp(Math.pow(10, 0.5 * (logF + 5)), 0.08, 8); }
  function addKernel(fl, p, w) {
    if (!fl || w < 0.01) return;
    fl.sum += w;
    if (fl.n >= FL_MAX) return;
    var o = fl.n * 4; fl.k[o] = p[0]; fl.k[o + 1] = p[1]; fl.k[o + 2] = p[2]; fl.k[o + 3] = w; fl.n++;
  }

  function loopTexture(loops, T, buf, fl) {
    buf = buf || new Float32Array(LOOP_W * LOOP_MAX * 4);
    buf.fill(0);
    if (fl) { fl.k.fill(0); fl.n = 0; fl.sum = 0; fl.now = []; fl.cmes = 0; if (fl.f) { fl.f.fill(0); fl.fn = 0; } }
    var regs = loops.regions || [], rs = [], prevCme = [], lit = [];
    for (var g = 0; g < regs.length; g++) {
      rs.push(regionState(regs[g], T));
      prevCme.push(regionState(regs[g], T - regs[g].Tc).cme);
      if (fl && rs[g].phase !== 'winding' && rs[g].F + rs[g].post > 0.05)
        fl.now.push({ reg: g, cls: flareClass(rs[g].logF), phase: rs[g].phase, cme: rs[g].cme });
    }
    for (var i = 0; i < loops.length; i++) {
      var L = loops[i], o = i * LOOP_W * 4;
      if (L.kind >= 2) { staticLoop(L, T, buf, o); continue; }
      var cyc = ((T / L.life + L.ph) % 1 + 1) % 1;
      var hMul = 1 + 0.08 * Math.sin(2 * Math.PI * cyc * 3), wMul = 1, bMul = 1;
      var az = L.az, twist = L.twist, kink = L.kink, F = 0, R = null, st = null, E;
      if (L.kind === 0 && L.reg >= 0 && regs[L.reg]) {
        R = regs[L.reg]; st = rs[L.reg];
        /* Sheared: the loops swing from across the polarity line toward
         * lying along it, wind tighter and kink, and stand a little taller
         * as the stored energy grows. After the flare the new loops are
         * lower and relaxed. */
        var sh = Math.min(st.S, 4) / 4;
        az += R.hemi * 1.15 * sh;
        twist *= 1 + 0.6 * st.S; kink *= 1 + 0.55 * st.S;
        hMul *= (1 + 0.15 * sh) * (1 - 0.25 * Math.min(1, st.post));
        bMul = 0.85 + 0.15 * sh;
        F = st.F;
        if (st.cme && L.k === R.mid && st.phase !== 'winding') {
          /* The rope over the arcade goes: up, out, gone. */
          E = st.phase === 'flare' ? 0.3 * st.e : 0.3 + 0.7 * st.e;
          hMul = 1 + 18 * E * E; wMul = 1 + 2.5 * E; bMul *= 1 - E;
          if (fl && E > 0 && E < 1) fl.cmes++;
        } else if (prevCme[L.reg] && L.k === R.mid && st.phase === 'winding') {
          bMul *= Math.min(1, st.u / 0.08);                // and a new one rises in its place
        }
        bMul *= 1 + 2.5 * st.F + 0.8 * st.post;
      } else if (L.erupt && cyc > 0.82) {                  // a prominence's eruption: up, out, gone
        E = (cyc - 0.82) / 0.18;
        hMul = 1 + 18 * E * E; wMul = 1 + 2.5 * E; bMul = 1 - E;
        F = 0.8 * (E < 0.1 ? E / 0.1 : Math.exp(-(E - 0.1) / 0.3));
        if (fl && E < 1) { fl.cmes++; if (F > 0.05) fl.now.push({ reg: -1, cls: 'prominence', phase: 'erupting', cme: true }); }
      } else {
        bMul = Math.min(1, cyc / 0.06) * (L.erupt ? 1 : Math.min(1, (1 - cyc) / 0.08));   // fade in, and out
      }
      if (L.kind === 1) {
        /* A prominence's feet are sheared over its life too, which is what
         * winds the rope that finally erupts. */
        az += (L.c[1] >= 0 ? 1 : -1) * 0.8 * cyc;
        twist *= 1 + 1.2 * cyc;
      }
      var c = L.c;
      var e1 = unit(crs(c, Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = crs(c, e1);
      var ax = [e1[0] * Math.cos(az) + e2[0] * Math.sin(az), e1[1] * Math.cos(az) + e2[1] * Math.sin(az), e1[2] * Math.cos(az) + e2[2] * Math.sin(az)];
      var side = crs(c, ax);
      var lean = 0.25 * Math.sin(2 * Math.PI * (T / (L.life * 0.37) + L.id));
      var A = unit([c[0] - ax[0] * L.span, c[1] - ax[1] * L.span, c[2] - ax[2] * L.span]);
      var B = unit([c[0] + ax[0] * L.span, c[1] + ax[1] * L.span, c[2] + ax[2] * L.span]);
      if (R) {
        /* And the real differential rotation underneath: each foot is
         * carried at its own latitude's rate, relative to the region's. */
        var tw = st.u * R.Tc, s0 = c[1] * c[1];
        A = spinY(A, R.al * R.Oeq * (A[1] * A[1] - s0) * tw);       // the higher foot lags,
        B = spinY(B, R.al * R.Oeq * (B[1] * B[1] - s0) * tw);       // which in the star's frame is forward of spin
      }
      if (F > 0.01 || (st && st.post > 0.01)) {
        var fw = F + (st ? 0.25 * st.post : 0);
        addKernel(fl, A, fw); addKernel(fl, B, fw);
        /* Where this region's flash stands: the middle of its lit feet. */
        if (fl && fl.f && R) {
          var lg = lit[L.reg] || (lit[L.reg] = [0, 0, 0]);
          lg[0] += A[0] + B[0]; lg[1] += A[1] + B[1]; lg[2] += A[2] + B[2];
        }
      }
      var h = L.h * hMul, cx = 0, cy = 0, cz = 0, pts = [];
      for (var j = 0; j <= LOOP_SEG; j++) {
        var s = j / LOOP_SEG;
        var base = unit([A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, A[2] + (B[2] - A[2]) * s]);
        var sn = Math.sin(Math.PI * s);
        var arch = h * Math.pow(sn, L.kind === 1 ? 0.55 : 0.9);
        /* the coil: the whole loop axis wound into a slow helix, which is
         * what a kinking, twisted flux rope looks like */
        var kp = 2 * Math.PI * (L.kinkTurns * s + T / (L.life * 0.25) + L.id);
        var kAmp = kink * h * sn;
        var radial = base;
        var p = [0, 0, 0];
        for (var q = 0; q < 3; q++) p[q] = base[q] * (1 + arch) + side[q] * (lean * h * sn + kAmp * Math.cos(kp)) + radial[q] * kAmp * 0.6 * Math.sin(kp);
        pts.push(p); cx += p[0]; cy += p[1]; cz += p[2];
        buf[o + j * 4] = p[0]; buf[o + j * 4 + 1] = p[1]; buf[o + j * 4 + 2] = p[2];
      }
      var n1 = LOOP_SEG + 1; cx /= n1; cy /= n1; cz /= n1;
      var rad = 0;
      for (j = 0; j < n1; j++) rad = Math.max(rad, Math.hypot(pts[j][0] - cx, pts[j][1] - cy, pts[j][2] - cz));
      var w = L.w * wMul;
      var b = o + n1 * 4;
      buf[b] = cx; buf[b + 1] = cy; buf[b + 2] = cz; buf[b + 3] = rad + w * 4;
      buf[b + 4] = w; buf[b + 5] = twist; buf[b + 6] = L.bright * bMul; buf[b + 7] = L.kind;
      buf[b + 8] = (T / L.spin) % 4096; buf[b + 9] = L.id; buf[b + 10] = L.flow; buf[b + 11] = Math.min(F, 4);
    }
    /* One flash a flaring region. Its curve is the flare's own (st.F over
     * st.amp is the 0-1 rise and decay), plus a few percent for the
     * post-flare arcade, which goes on glowing in X-rays for hours. */
    if (fl && fl.f) for (g = 0; g < regs.length && fl.fn < FLASH_MAX; g++) {
      var lc = lit[g], sg = rs[g];
      if (!lc || sg.phase === 'winding') continue;
      var fs = flashPeak(sg.logF) * (sg.F + 0.04 * sg.post) / sg.amp;
      if (fs < 0.004) continue;
      var lu = unit(lc), fo = fl.fn * 4;
      fl.f[fo] = lu[0]; fl.f[fo + 1] = lu[1]; fl.f[fo + 2] = lu[2]; fl.f[fo + 3] = fs; fl.fn++;
    }
    return buf;
  }

  /* When each region next lets go, for the readout and the "next flare"
   * button: [{reg, t (star seconds), cls, cme}], soonest first. */
  function nextFlares(loops, T) {
    var regs = loops.regions || [], out = [];
    for (var g = 0; g < regs.length; g++) {
      var st = regionState(regs[g], T), t = st.tNext;
      var nx = regionState(regs[g], t + 1);
      out.push({ reg: g, t: t, cls: flareClass(nx.logF), cme: nx.cme, Tc: regs[g].Tc });
    }
    return out.sort(function (a, b) { return a.t - b.t; });
  }

  /* ---- metallicity, isotopes, fossil fields (round 3) ------------------
   * Each in its OWN forked substream, like age, so no existing star moves. */

  /* [Fe/H], dex. The galactic disc gets richer in metals over time, so
   * older stars lean metal-poor; about one in fifty is a halo star, far
   * poorer. Sun = 0. */
  function metalFromSeed(seed, ageGyr) {
    var r = new RNG(seed).fork('star-metal');
    var u1 = r.next(), u2 = r.next(), halo = r.next() < 0.02;
    var g = Math.sqrt(-2 * Math.log(Math.max(u1, 1e-9))) * Math.cos(2 * Math.PI * u2);
    var feh = halo ? -1.5 + 0.5 * g : 0.05 - 0.035 * Math.min(ageGyr, 12) + 0.18 * g;
    return clamp(feh, halo ? -3 : -1.2, 0.5);
  }

  /* Radioactive inventory. A star born soon after a nearby supernova (or a
   * neutron-star merger) inherits a fresh dose of r-process material, live
   * radioisotopes among it. Young stars are likelier to have had one lately;
   * what they got then decays on each isotope's own clock. */
  var ISOTOPES = [
    { name: 'Al-26',  half: 0.717e-3, line: null, note: 'gamma 1.809 MeV' },
    { name: 'Fe-60',  half: 2.62e-3,  line: null, note: 'gamma 1.173, 1.332 MeV' },
    { name: 'Pu-244', half: 0.080,    line: null, note: 'no visible line' },
    { name: 'Sm-146', half: 0.092,    line: null, note: 'no visible line' },
    { name: 'U-235',  half: 0.704,    line: null, note: 'blended with U-238' },
    { name: 'U-238',  half: 4.468,    line: 385.96, note: 'U II 385.96 nm' },
    { name: 'Th-232', half: 14.05,    line: 401.91, note: 'Th II 401.91 nm' }
  ];
  function isotopesFromSeed(seed, ageGyr) {
    var r = new RNG(seed).fork('star-isotopes');
    var p = 0.04 + 0.6 * Math.exp(-ageGyr / 0.8);
    var enriched = r.next() < p;
    var rEnh = enriched ? 0.35 + 0.65 * r.next() : 0.05 * r.next();
    return { enriched: enriched, rEnh: rEnh };
  }
  function isotopeLeft(ageGyr) {
    return ISOTOPES.map(function (it) { return { name: it.name, left: Math.pow(2, -ageGyr / it.half), note: it.note, line: it.line }; });
  }

  /* Fossil field: stars with no convective envelope still carry the field
   * they were born with, frozen in. Most A and B stars have only a weak one;
   * about one in seven (the Ap/Bp stars) has a strong, tilted dipole. */
  function fossilFromSeed(seed) {
    var r = new RNG(seed).fork('star-fossil');
    var strong = r.next() < 0.15;
    var B = strong ? Math.exp(Math.log(300) + r.next() * Math.log(30)) : 0.5 + r.next() * 20;   // gauss at the pole
    return { B: B, tilt: (strong ? 15 + r.next() * 75 : r.next() * 30) * Math.PI / 180, az: r.next() * Math.PI * 2 };
  }

  /* Absorption lines, 380-700 nm. Depth 0..1 from temperature, [Fe/H],
   * evolution and the isotope inventory. Rough curves, chosen so each class
   * reads the way textbook spectra do: Balmer lines peak in the A stars, Ca
   * II H and K in the G and K stars, TiO bands rule the M stars, He I only
   * shows in the B stars. */
  function gauss(x, m, w) { var q = (x - m) / w; return Math.exp(-q * q); }
  function spectrumLines(d, feh, iso, mass, wd) {
    var T = d.T, lt = Math.log10(T), Z = Math.pow(10, feh), L = [];
    if (d.compact === 'ns') return L;                   // a featureless continuum in visible light
    if (d.compact === 'wd') {
      /* A DA white dwarf: pure hydrogen on top, because in that gravity
       * everything heavier sinks out of sight within days to years. Balmer
       * lines enormously broadened by the pressure. */
      var hd = 0.8 * gauss(lt, Math.log10(12000), 0.35) + 0.05, hw = 1.5 + 6 * gauss(lt, Math.log10(12000), 0.2);
      var Bmg = wd && wd.B ? wd.B : 0;
      [[656.28, 'Hα'], [486.13, 'Hβ'], [434.05, 'Hγ'], [410.17, 'Hδ']].forEach(function (h) {
        if (Bmg > 1e5) {
          /* Zeeman effect: a strong field splits each line into three. */
          var dl = Math.min(60, 4.67e-12 * h[0] * h[0] * Bmg);
          L.push({ l: h[0] - dl, d: hd * 0.6, w: hw * 0.6, n: '' }, { l: h[0], d: hd * 0.6, w: hw * 0.6, n: h[1] + ' split' }, { l: h[0] + dl, d: hd * 0.6, w: hw * 0.6, n: '' });
        } else L.push({ l: h[0], d: hd, w: hw, n: h[1] });
      });
      if (wd && wd.polluted) {
        /* Metals in a white dwarf mean it is eating rocky debris right now. */
        L.push({ l: 393.37, d: 0.5, w: 0.5, n: 'Ca K' }, { l: 396.85, d: 0.4, w: 0.5, n: '' }, { l: 448.1, d: 0.35, w: 0.3, n: 'Mg II' },
               { l: 438.35, d: 0.2, w: 0.2, n: 'Fe' }, { l: 527.04, d: 0.15, w: 0.2, n: '' });
      }
      return L;
    }
    var hD = 0.85 * gauss(lt, Math.log10(9500), 0.16) + 0.06, hW = 0.5 + 2.2 * gauss(lt, Math.log10(9500), 0.14);
    [[656.28, 'Hα'], [486.13, 'Hβ'], [434.05, 'Hγ'], [410.17, 'Hδ'], [397.01, '']].forEach(function (h) { L.push({ l: h[0], d: hD, w: hW, n: h[1] }); });
    var caD = 0.9 * clamp(0.45 + 0.55 * Math.sqrt(Z), 0, 1.2) * (1 - smooth(6500, 11000, T)), caW = 0.4 + 1.6 * (1 - smooth(4500, 7000, T));
    L.push({ l: 393.37, d: caD, w: caW, n: 'Ca K' }, { l: 396.85, d: caD * 0.95, w: caW, n: 'H' });
    var naD = 0.8 * Math.pow(Z, 0.4) * (1 - smooth(5000, 7500, T));
    L.push({ l: 589.0, d: naD, w: 0.3, n: 'Na D' }, { l: 589.6, d: naD * 0.9, w: 0.3, n: '' });
    var mgD = 0.6 * Math.sqrt(Z) * (1 - smooth(5500, 8500, T));
    L.push({ l: 517.3, d: mgD, w: 0.35, n: 'Mg b' }, { l: 518.4, d: mgD, w: 0.35, n: '' });
    L.push({ l: 430.5, d: 0.55 * Math.sqrt(Z) * gauss(T, 5000, 1100), w: 1.3, n: 'G band' });
    var feD = 0.5 * Math.pow(Z, 0.6) * (1 - smooth(5500, 9000, T));
    [404.58, 438.35, 440.48, 495.76, 527.04, 532.80, 537.15, 561.56, 616.6, 649.5].forEach(function (l, i) { L.push({ l: l, d: feD * (0.6 + 0.4 * ((i * 7) % 5) / 4), w: 0.18, n: i === 1 ? 'Fe' : '' }); });
    var tiD = 0.75 * Math.pow(Z, 0.3) * (1 - smooth(3400, 4200, T));
    [476.1, 495.4, 516.7, 544.8, 616.0, 670.5].forEach(function (l, i) { L.push({ l: l, d: tiD, w: 11, band: true, n: i === 3 ? 'TiO' : '' }); });
    var heD = 0.5 * gauss(lt, Math.log10(20000), 0.12);
    [[447.15, 'He I'], [402.62, ''], [587.56, ''], [667.82, '']].forEach(function (h) { L.push({ l: h[0], d: heD, w: 0.35, n: h[1] }); });
    /* r-process and radioactive lines. Real ones are a few percent deep at
     * most; drawn several times deeper here so they can be seen. */
    var left = isotopeLeft(d.ageGyr);
    var u = left[5].left, th = left[6].left;
    var cool = 1 - smooth(6500, 9000, T);
    L.push({ l: 412.97, d: 0.45 * iso.rEnh * Math.sqrt(Z) * cool, w: 0.2, n: 'Eu II', boost: true });
    L.push({ l: 401.91, d: 0.4 * iso.rEnh * th * cool, w: 0.2, n: 'Th II', boost: true });
    L.push({ l: 385.96, d: 0.4 * iso.rEnh * u * cool, w: 0.2, n: 'U II', boost: true });
    /* Technetium has no stable isotope and Tc-99 lasts 0.2 Myr, so its lines
     * prove the star is making it inside right now: only late giants. */
    if (d.post > 0.7 && mass >= 1 && mass <= 4) [[423.82, 'Tc I'], [426.23, ''], [429.71, ''], [403.16, '']].forEach(function (t) { L.push({ l: t[0], d: 0.4, w: 0.2, n: t[1], boost: true }); });
    return L;
  }

  /* Field lines of a tilted dipole, r = Lshell sin^2(theta) in magnetic
   * coordinates, for the fossil-field stars (kind 2), and for a fast-
   * spinning strong-field B star two corotating plasma clouds where the
   * magnetic and rotational equators cross (kind 3, the "centrifugal
   * magnetosphere" seen on sigma Ori E). */
  function fossilLoops(fos, d) {
    var out = [];
    var m = [Math.sin(fos.tilt) * Math.sin(fos.az), Math.cos(fos.tilt), Math.sin(fos.tilt) * Math.cos(fos.az)];
    var e1 = unit(crs(m, [0.31, 0.12, 0.94])), e2 = crs(m, e1);
    var strong = fos.B > 200;
    var vis = d.compact === 'ns' ? 0.5 : clamp(Math.log10(fos.B) / 3.5, 0.15, 1);       // 1 G faint, ~3 kG full
    var nL = strong ? 10 : 6;
    for (var i = 0; i < nL; i++) {
      var phi = i * 2 * Math.PI / nL + 0.2;
      var Ls = d.compact === 'ns' ? 2 + (i % 3) * 1.5 : (strong ? 1.6 : 1.3) + (i % 2) * (strong ? 1.1 : 0.4);
      var dd = [e1[0] * Math.cos(phi) + e2[0] * Math.sin(phi), e1[1] * Math.cos(phi) + e2[1] * Math.sin(phi), e1[2] * Math.cos(phi) + e2[2] * Math.sin(phi)];
      out.push({ kind: 2, m: m, dir: dd, Ls: Ls, w: (strong ? 0.035 : 0.02) * Ls, twist: 0.25, bright: 0.55 * vis, id: i / nL, spin: 3600 * 6, flow: i % 2 ? 1 : -1 });
    }
    /* Clouds: magnetic equator (perpendicular to m) meets the rotation
     * equator along n = m x pole, at about the corotation radius. */
    if (strong && d.T > 10000 && !d.compact) {
      var n = unit(crs(m, [0, 1, 0]));
      var rc = Math.min(3.2, Math.max(1.8, Math.pow(d.Prot / 1.0, 2 / 3) * 2.0));
      [1, -1].forEach(function (sg, k) {
        out.push({ kind: 3, center: [n[0] * sg * rc, n[1] * sg * rc, n[2] * sg * rc], m: m, w: 0.28, twist: 0.15, bright: 0.9 * vis, id: 0.5 + k * 0.3, spin: 3600 * 3, flow: sg });
      });
    }
    return out;
  }


  /* ---- THE SHADER --------------------------------------------------------
   * One copy, used by the game (gl.js) and by the standalone test page,
   * which adds its own main() to GLSL_CORE. */
  var GLSL_CORE = `#version 300 es
precision highp float;
precision highp int;
out vec4 frag;

uniform vec2 uRes;
uniform vec3 uCam, uFwd, uRight, uUp;
uniform float uTanHalf;
uniform mat3 uSpin;             // world -> star body frame
uniform float uTeff, uGranN, uSupN, uAmp, uConv, uAct, uChromoH, uChromo;
uniform float uPhase, uSupPhase, uSpotPhase;
uniform vec3 uSeedOff;
uniform vec2 uSpotBand;
uniform int uMode, uColMode;
uniform vec3 uGameCol;
uniform float uEnhance;
uniform float uCamAlt;
uniform float uSpotK;
uniform float uFeh;
uniform int uKind;              // 0 an ordinary star, 1 white dwarf, 2 neutron star
uniform float uLensU;           // neutron star: Schwarzschild radius over radius
uniform vec3 uMagAxis;          // magnetic axis, star frame
uniform float uCapT;
/* Winding and flares (1.8.2). uDR: the spots' differential rotation, as
 * two overlapping windows (angle at the pole for each, and the weight of
 * the first) so the shear never grows without end. uFlare: the feet of
 * flaring loops, star frame, w the strength; uFlareW their size. */
uniform vec4 uDR;
uniform vec4 uFlare[16];
uniform int uFlareN;
uniform float uFlareW;
/* The flashes (2026-12-21): one per flaring region, star frame, w its
 * strength - 1 is an M1 at its peak (loopTexture, flashPeak). */
uniform vec4 uFlashAt[4];
uniform int uFlashN;
uniform float uFlareSum;            // polar-cap heating factor           // umbra temperature over the photosphere's          // camera height above the surface, radii
uniform highp sampler2D uLoops;
uniform int uLoopN;
const int LSEG = 12;
/* A neutron star's crust quake (test page): site in the star's frame and
 * strength, and how far its ring has spread, in units of 0.22 rad. */
uniform vec4 uQuake;
uniform float uQuakeR;

const float PI = 3.14159265;

/* Integer hash: identical on every GPU, no sin() precision lottery. */
uvec3 pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(vec3 c) { return vec3(pcg3(uvec3(ivec3(c) + 65536))) * (1.0 / 4294967296.0); }
float hash1(vec3 c) { return hash3(c).x; }

float vnoise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  float a = hash1(i), b = hash1(i + vec3(1, 0, 0)), c = hash1(i + vec3(0, 1, 0)), d = hash1(i + vec3(1, 1, 0));
  float e = hash1(i + vec3(0, 0, 1)), g = hash1(i + vec3(1, 0, 1)), h = hash1(i + vec3(0, 1, 1)), k = hash1(i + vec3(1, 1, 1));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
float fbm3(vec3 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 7.1) + 0.2 * vnoise(p * 4.11 + 3.7); }

/* GRANULES: a power-weighted Voronoi field. Each cell is one granule with
 * its own age; it swells while young and shrinks as it dies, so its
 * neighbours flood in over it, which is what real granules do. One hash per
 * cell feeds the jitter, the age offset and the wobble. */
vec4 granCells(vec3 P, float ph) {
  vec3 i = floor(P), f = P - i;
  float F1 = 8.0, F2 = 8.0, id = 0.0, lw = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 h = hash3(i + o);
    float a = fract(ph + fract(h.x * 7.31 + h.y * 3.17));
    float life = sin(PI * a);
    vec3 wob = sin(2.0 * PI * (vec3(ph * 0.25, ph * 0.375, ph * 0.3125) + h.zxy));
    vec3 pt = o + 0.5 + 0.7 * (h - 0.5) + 0.12 * wob;
    float d = length(pt - f) / (0.7 + 0.45 * life);
    if (d < F1) { F2 = F1; F1 = d; id = h.y; lw = life; }
    else if (d < F2) { F2 = d; }
  }
  return vec4(F1, F2, id, lw);
}

/* SUPERGRANULES: plain Voronoi, slow drift. Also returns the offset to the
 * nearest cell centre, which gives the outflow direction (Doppler) and the
 * spokes of H-alpha fibrils. */
vec2 superCells(vec3 P, float ph, out vec3 toC, out float sid) {
  vec3 i = floor(P), f = P - i;
  float F1 = 8.0, F2 = 8.0;
  toC = vec3(0.0); sid = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 h = hash3(i + o + 911.0);
    vec3 pt = o + 0.5 + 0.75 * (h - 0.5) + 0.08 * sin(2.0 * PI * (ph * 0.25 + h.zxy));
    vec3 v = pt - f;
    float d = length(v);
    if (d < F1) { F2 = F1; F1 = d; toC = v; sid = h.x; }
    else if (d < F2) { F2 = d; }
  }
  return vec2(F1, F2);
}

/* Planck, lambda in microns. Only ratios are ever used. */
float planck(float lam, float T) {
  return 1.0 / (lam * lam * lam * lam * lam * (exp(14388.0 / (lam * T)) - 1.0));
}
vec3 planck3(vec3 lam, float T) { return vec3(planck(lam.x, T), planck(lam.y, T), planck(lam.z, T)); }

const vec3 LAM_RGB = vec3(0.61, 0.55, 0.465);
const vec3 TINT_NIR = vec3(1.0, 0.62, 0.32);
const vec3 TINT_CAK = vec3(0.66, 0.46, 1.0);
const vec3 TINT_HA  = vec3(1.0, 0.34, 0.14);
const vec3 TINT_X   = vec3(0.72, 0.86, 1.0);
const vec3 TINT_HG  = vec3(0.42, 0.46, 1.0);   // H-gamma, 434 nm (2026-12-24)
const vec3 TINT_UV  = vec3(0.74, 0.95, 0.42);  // far ultraviolet, 160 nm: false colour, as every UV picture is

/* Planck ratio B(T)/B(Tc), safe when both exponentials overflow. */
float bRatio(float lam, float T, float Tc) {
  float x = 14388.0 / (lam * T), xc = 14388.0 / (lam * Tc);
  return exp(xc - x) * (1.0 - exp(-xc)) / max(1.0 - exp(-x), 1e-30);
}

/* The disc centre's colour in white light, for the corona glow. */
vec3 centreRGB() {
  float Tc = uTeff * pow(1.25, 0.25);
  vec3 Bc = planck3(LAM_RGB, Tc);
  vec3 bb = Bc / max(Bc.x, max(Bc.y, Bc.z));
  return uColMode == 0 ? uGameCol : uColMode == 2 ? mix(uGameCol, bb, 0.5) : bb;
}

/* Turn p about the pole by a: the same sense as Star.spinY in JS. */
vec3 spinY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

/* How hard the flare ribbons shine here: a sum over the feet of the
 * flaring loops, broken up by the granulation they sit in. */
float flareAt(vec3 p) {
  float fk = 0.0;
  float iw = 1.0 / (uFlareW * uFlareW);
  for (int i = 0; i < 16; i++) {
    if (i >= uFlareN) break;
    vec3 q = p - uFlare[i].xyz;
    fk += uFlare[i].w * exp(-dot(q, q) * iw);
  }
  if (fk > 0.002) fk *= 0.55 + 0.9 * vnoise(p * 400.0 + uSeedOff);
  return fk;
}

/* Bright, evenly spaced hues for the false-colour field view. */
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }

/* A magnetogram: field along the line of sight, as a real one is made, by
 * measuring the Zeeman splitting of one line point by point. Gold is field
 * pointing out of the star, blue into it. */
/* The activity field that places spots and plage, before its latitude
 * band: the same lookup surface() makes, so the magnetogram's polarity
 * follows the regions it draws. */
float spotField(vec3 p) {
  float y2 = p.y * p.y;
  float s1 = fbm3(spinY(p, uDR.x * y2) * 3.2 + uSeedOff * 0.013 + vec3(0.0, 0.0, uSpotPhase));
  float s2 = fbm3(spinY(p, uDR.y * y2) * 3.2 + uSeedOff * 0.013 + vec3(17.3, 5.1, uSpotPhase));
  float wq = uDR.z;
  return 0.5 + (mix(s2, s1, wq) - 0.5) / sqrt(wq * wq + (1.0 - wq) * (1.0 - wq));
}
vec3 magnetogram(vec3 p, float mu, float foot, float net, float sid, float spP, float spU, float plage, float dG) {
  float Bz = 0.0;
  if (uKind == 0 && uConv > 0.1) {
    /* Network: small knots of either sign at the supergranule edges. */
    float frag = mix(0.4, smoothstep(0.5, 0.75, vnoise(p * uSupN * 14.0 + uSeedOff)), 1.0 - smoothstep(0.3, 0.9, foot * uSupN * 14.0));
    float sgn = vnoise(p * uSupN * 3.0 + uSeedOff.zxy + sid * 5.0) < 0.5 ? -1.0 : 1.0;
    Bz += net * frag * sgn * 0.8;
    /* Active regions: leading and following spots opposite (Hale's law),
     * the order reversed between hemispheres. */
    /* Which half of the region you are in decides the sign: the east-west
     * slope of the same activity field that places the spots. (Reading it
     * off the longitude cut the star into wedges that all met at the poles,
     * like a beach ball; star test page, 2026-12-22.) Right over a pole east
     * and west mean nothing, so there a region is simply mixed. */
    vec3 west = cross(vec3(0.0, 1.0, 0.0), p);
    float cl = length(west);
    west *= 0.04 / max(cl, 1e-4);
    vec3 sp = uSeedOff * 0.013 + vec3(0.0, 0.0, uSpotPhase);
    float slope = spotField(normalize(p + west)) - spotField(normalize(p - west));
    float hale = sign(p.y + 1e-4) * clamp(-slope * 60.0, -1.0, 1.0);
    float mixed = clamp((fbm3(p * 6.4 + sp + 11.3) - fbm3(p * 6.4 + sp - 7.9)) * 10.0, -1.0, 1.0);
    float pol = mix(mixed, hale, smoothstep(0.15, 0.5, cl));
    Bz += pol * (0.35 * plage + 0.5 * spP + 0.4 * spU);
    /* The polar field: above about 60 degrees the network is all one sign,
     * north against south, the open field of the polar coronal holes. */
    float polar = smoothstep(0.82, 0.97, abs(p.y));
    float knot = smoothstep(0.55, 0.8, vnoise(p * uSupN * 9.0 + uSeedOff.yzx));
    Bz += polar * sign(p.y) * (sin(uSeedOff.x) > 0.0 ? 1.0 : -1.0) * (0.1 + 0.9 * knot) * 0.55;
    /* Loop footpoints: one end out, the other in. */
    for (int i = 0; i < 16; i++) {
      if (i >= uLoopN) break;
      vec4 pr = texelFetch(uLoops, ivec2(LSEG + 2, i), 0);
      if (pr.w > 1.5) continue;
      vec3 a = normalize(texelFetch(uLoops, ivec2(0, i), 0).xyz), b = normalize(texelFetch(uLoops, ivec2(LSEG, i), 0).xyz);
      float w2 = pr.x * pr.x * 9.0;
      Bz += min(pr.z, 1.5) * (exp(-dot(p - a, p - a) / w2) - exp(-dot(p - b, p - b) / w2));
    }
  } else {
    Bz += 0.9 * dot(p, uMagAxis);                       // a buried or fossil dipole: half out, half in
    Bz += 0.15 * length(uMagAxis) * (fbm3(p * 6.0 + uSeedOff * 0.01) - 0.5);
  }
  float v = clamp(Bz * sqrt(max(mu, 0.0)) * uEnhance, -1.0, 1.0);
  vec3 col = mix(vec3(0.16, 0.15, 0.2), v > 0.0 ? vec3(1.0, 0.8, 0.3) : vec3(0.25, 0.6, 1.0), pow(abs(v), 0.7));
  return col * (0.92 + 0.12 * dG);
}

vec3 surface(vec3 p, vec3 rd, float mu, float foot) {
  /* ---- granulation, faded out as granules drop below a pixel: an
   * unresolved surface really is smooth, and skipping the work there is
   * also what keeps the far view cheap. */
  /* Faded in between about 7 and 2 pixels a granule (2026-12-17: at 3
   * pixels a cell reads as noise, not as cells). */
  float fadeG = uGranN > 0.0 ? 1.0 - smoothstep(0.15, 0.45, foot * uGranN) : 0.0;
  float dG = 0.0, vG = 0.0;
  if (fadeG > 0.0) {
    vec3 P = p * uGranN + uSeedOff;
    /* Bend the cell walls: straight Voronoi edges read as cracked mud. */
    P += 0.32 * sin(P.zxy * 1.31 + vec3(1.7, 4.2, 2.9)) + 0.14 * sin(P.yzx * 2.87 + vec3(5.1, 0.3, 3.6));
    vec4 w = granCells(P, uPhase);
    float r = w.x / w.y;                                // 0 at a granule's heart, 1 on its edge
    float edge = smoothstep(0.5 + 0.12 * w.z, 1.0, r);
    edge *= edge;
    float b = (0.6 + 0.4 * w.w) * (0.7 + 0.6 * w.z);    // each granule its own brightness and age
    float dome = 1.0 - 0.55 * r * r;
    /* A few big old granules go dark in the middle before they split:
     * "exploding granules". */
    dome -= step(0.82, w.z) * w.w * 0.7 * (1.0 - r) * (1.0 - r);
    dG = (mix(b * dome, -1.5, edge) - 0.42) * fadeG;
    vG = (mix(0.3 + 0.9 * dome * w.w, -2.0, edge) - 0.2) * fadeG;
  }

  /* ---- supergranule network (only the chromospheric and Doppler views
   * use it; white light barely shows it, so it is not paid for there). */
  float net = 0.0, sF1 = 0.5, sid = 0.0, sGap = 1.0;
  vec3 toC = vec3(0.0);
  float fadeS = 1.0 - smoothstep(0.15, 0.45, foot * uSupN);
  if (uSupN > 0.0 && fadeS > 0.0 && uMode >= 2) {
    vec2 s = superCells(p * uSupN + uSeedOff * 0.37, uSupPhase, toC, sid);
    net = 1.0 - smoothstep(0.0, 0.3, s.y - s.x);
    net *= net;
    net *= smoothstep(0.25, 0.7, vnoise(p * uSupN * 4.0 + uSeedOff));   // clumpy, not a wire
    net *= fadeS;
    sF1 = s.x; sGap = s.y - s.x;
  }

  /* ---- spots and plage, from activity */
  float spU = 0.0, spP = 0.0, plage = 0.0;
  if (uAct > 0.01) {
    float lat = abs(p.y);
    float band = uSpotBand.x < 0.01 ? 1.0 :
      smoothstep(uSpotBand.x - 0.05, uSpotBand.x + 0.03, lat) * (1.0 - smoothstep(uSpotBand.y, uSpotBand.y + 0.1, lat));
    if (band > 0.0) {
      /* Differential rotation: the poles lag the equator, so the spot
       * field is looked up turned back by alpha * sin^2(lat) of the angle
       * the equator gained. Two windows half a spot-lifetime apart,
       * crossfaded, so the pattern is sheared but never smeared into
       * stripes: old spots fade as new ones form. */
      float y2 = p.y * p.y;
      float s1 = fbm3(spinY(p, uDR.x * y2) * 3.2 + uSeedOff * 0.013 + vec3(0.0, 0.0, uSpotPhase));
      float s2 = fbm3(spinY(p, uDR.y * y2) * 3.2 + uSeedOff * 0.013 + vec3(17.3, 5.1, uSpotPhase));
      float wq = uDR.z;
      float s = (0.5 + (mix(s2, s1, wq) - 0.5) / sqrt(wq * wq + (1.0 - wq) * (1.0 - wq))) * band;
      float th = mix(0.8, 0.64, uAct);
      plage = smoothstep(th - 0.1, th - 0.01, s);
      if (plage > 0.0) {
        float sf = s + 0.12 * (vnoise(p * 22.0 + uSeedOff * 0.07 + vec3(uSpotPhase * 3.0)) - 0.5);
        spP = smoothstep(th, th + 0.02, sf);
        spU = smoothstep(th + 0.035, th + 0.05, sf);
      }
    }
  }

  /* ---- temperature where this ray meets tau = 1. Eddington's grey
   * atmosphere, T^4 = 3/4 Teff^4 (tau + 2/3) at tau = mu, gives limb
   * darkening that is right per wavelength for free: strong in blue, weak
   * in the infrared, no fitted coefficients. */
  float edd = pow(0.75 * (mu + 0.6667), 0.25);
  float T0 = uTeff * edd;
  float spotT = mix(mix(1.0, 0.5 + 0.5 * uSpotK, spP), uSpotK, spU);
  float gr = dG * uAmp * uEnhance * (0.35 + 0.65 * mu) * (1.0 - spP);
  float fac = plage * (1.0 - spP) * 0.06 * pow(1.0 - mu, 1.5) * uConv;   // faculae, brightest near the limb
  float fk = uFlareN > 0 ? flareAt(p) : 0.0;
  float T = T0 * (1.0 + gr + fac + 0.10 * fk * (uMode == 1 ? 0.4 : 1.0)) * spotT;
  if (uKind == 2) {
    /* Neutron star: the magnetic poles are heated by particles raining
     * down the open field lines, so two hot caps ride round with the spin.
     * The rest of the crust is mottled by its buried field. */
    float a = acos(clamp(abs(dot(p, uMagAxis)), 0.0, 1.0));
    T *= 1.0 + uCapT * exp(-(a * a) / 0.05) + 0.06 * (fbm3(p * 5.0 + uSeedOff * 0.01) - 0.5);
    if (uQuake.w > 0.0) {
      /* A crust quake: a hot spot where the crust cracked and a ring of
       * heat running out from it. */
      float r = length(p - uQuake.xyz) / 0.22;
      T *= 1.0 + 1.5 * uQuake.w * (exp(-r * r * 2.0) + 0.7 * exp(-(r - uQuakeR) * (r - uQuakeR) * 6.0));
    }
  }
  if (uMode == 6) return magnetogram(p, mu, foot, net, sid, spP, spU, plage, dG);
  float Tc = uTeff * pow(1.25, 0.25);
  float K = uEnhance > 1.5 ? 1.8 : 1.0;

  vec3 col;
  if (uMode == 5) {                       // soft X-ray, ~0.1 keV
    if (uKind > 0) {
      float vis = uKind == 1 ? smoothstep(25000.0, 70000.0, uTeff) : 1.0;
      return TINT_X * bRatio(0.0124, T, Tc) * vis;
    }
    /* An ordinary photosphere is far too cool: what shines is the corona,
     * brightest over active regions and the network. */
    float cor = (0.03 + 1.3 * plage * (1.0 - 0.6 * spU) + 0.15 * net) * (0.15 + 1.5 * uAct) * (0.7 + 0.6 * (1.0 - mu));
    return TINT_X * (cor * uConv + 2.0 * fk);
  }
  if (uMode == 0) {                       // white light
    vec3 B = planck3(LAM_RGB, T), Bc = planck3(LAM_RGB, Tc);
    vec3 bbc = B / max(Bc.x, max(Bc.y, Bc.z));
    col = uColMode == 0 ? uGameCol * B / Bc : uColMode == 2 ? mix(uGameCol * B / Bc, bbc, 0.5) : bbc;
    /* Line blanketing: metals soak up blue light, so a metal-rich star is a
     * touch redder, a metal-poor one bluer. Blackbody view only, so the game
     * palette stays the game's. */
    if (uColMode == 1) col *= vec3(1.0, 1.0 - 0.025 * uFeh, 1.0 - 0.07 * uFeh);
  } else if (uMode == 1) {                // near infrared, 1.6 um: the opacity minimum, deepest view
    col = TINT_NIR * planck(1.6, T) / planck(1.6, Tc);
  } else if (uMode == 2) {                // Ca II K, 393 nm
    float Tph = T0 * (1.0 - 0.08 * gr) * spotT;          // faint reversed granulation, higher up
    float Iph = planck(0.3934, Tph) / planck(0.3934, Tc);
    float em = (0.08 + 1.1 * net * K * (0.5 + uAct) + 1.5 * plage * (1.0 - 0.7 * spU) + 4.0 * fk) * uChromo * (0.75 + 0.5 * (1.0 - mu));
    col = TINT_CAK * (mix(0.85, 0.32, uChromo) * Iph + em);
  } else if (uMode == 8) {                // far ultraviolet, 160 nm (2026-12-24)
    /* The photosphere of a cool star is nearly gone out here, so what shines
     * is the gas above it: the network, the plage and the ribbons, as in
     * calcium but harder. A hot star has no chromosphere to speak of and its
     * own surface blazes instead, its spots and caps very deep. */
    float Iuv = min(bRatio(0.16, T, Tc), 6.0);
    float emU = (0.05 + 1.3 * net * K * (0.4 + uAct) + 2.2 * plage * (1.0 - 0.8 * spU) + 6.0 * fk) * uChromo * (0.7 + 0.7 * (1.0 - mu));
    col = TINT_UV * (mix(0.95, 0.10, uChromo) * Iuv + emU);
  } else if (uMode == 3 || uMode == 7) {  // H-alpha line core, 656 nm; H-gamma, 434 nm
    float fibW = 0.0;
    if (fadeS > 0.0 && uSupN > 0.0) {
      /* Fibrils: streaks laid along the outflow from each cell's centre.
       * Noise stretched along the local flow and squeezed across it, so
       * the streaks bend with the cell rather than meeting in a point. */
      vec3 tdir = normalize(-(toC - p * dot(toC, p)) + 1e-5);
      vec3 bdir = cross(p, tdir);
      vec3 Ps = p * uSupN;
      float fib = vnoise(vec3(dot(Ps, bdir) * 22.0, dot(Ps, tdir) * 2.2, sid * 17.0));
      fibW = smoothstep(0.58, 0.82, fib) * smoothstep(0.2, 0.6, sF1) * smoothstep(0.0, 0.2, sGap) * fadeS;
    }
    float mott = uSupN > 0.0 ? (vnoise(p * uSupN * 4.0 + uSeedOff) - 0.5) * fadeS : 0.0;
    mott += 0.6 * (vnoise(p * uSupN * 18.0 + uSeedOff.zxy) - 0.5) * (1.0 - smoothstep(0.3, 0.9, foot * uSupN * 18.0));
    float ridge = 1.0 - abs(2.0 * fbm3(p * 2.2 + uSeedOff * 0.021) - 1.0);
    float fil = smoothstep(0.94, 0.985, ridge) * (0.3 + uAct);
    float Ich = 0.5 * (0.82 + 0.18 * mu) * (1.0 + 0.25 * mott - 0.45 * fibW * (1.0 - net) * K + 0.55 * net * K - 0.55 * fil)
              + 0.9 * plage * (1.0 - spU) - 0.3 * spU + 3.0 * fk;
    float Iph = 0.6 * planck(0.6563, T) / planck(0.6563, Tc);   // no chromosphere: the photosphere shows through
    if (uMode == 7) {
      /* H-gamma (2026-12-24): the same hydrogen two rungs up, a weaker line
       * that forms lower down. So the same filaments and fibrils, fainter,
       * over a violet photosphere whose spots show through. */
      float Ig = 0.7 * planck(0.434, T) / planck(0.434, Tc);
      col = TINT_HG * mix(Ig, mix(Ig, Ich, 0.55), uChromo);
    } else
    col = TINT_HA * mix(Iph, Ich, uChromo);
  } else {                                // Dopplergram: blue toward you, red away
    float vlos = vG * mu;                 // vertical flows read strongest at disc centre
    if (uSupN > 0.0 && fadeS > 0.0) {
      vec3 out_ = -(toC - p * dot(toC, p));       // horizontal outflow from the cell centre
      vec3 hw = transpose(uSpin) * out_;
      float sh = clamp(sF1, 0.0, 1.0);
      vlos += 1.3 * dot(normalize(hw + 1e-6), -rd) * sh * fadeS;   // near the limb these dominate
    }
    vlos *= (1.0 - 0.8 * spU) * mix(0.25, 1.0, uConv);
    vlos -= 1.2 * fk;                     // the ribbons' gas slams down: red
    float v = clamp(vlos * 0.6 * uEnhance, -1.0, 1.0);
    col = v > 0.0 ? mix(vec3(0.42), vec3(0.15, 0.4, 1.0), v) : mix(vec3(0.42), vec3(1.0, 0.22, 0.12), -v);
    col *= 0.55 + 0.45 * mu;
  }
  return col;
}


/* PROMINENCES AND LOOPS. Each is a tube along a polyline in the star's own
 * frame (a float texture, rewritten every frame by Star.loopTexture). The
 * ray is tested against every segment of the tubes whose bounding sphere it
 * passes. Across the tube, three strands wind round the axis, so it reads as
 * a twisted rope; the whole axis is also coiled, in JS. Returns emission,
 * coverage (how much plasma is in front of the disc, for absorption) and the
 * line-of-sight flow (+ toward you). */

vec3 gFC = vec3(0.0);   // the field view's colours, gathered by loops()

vec4 loops(vec3 ro, vec3 rd, float tMax, float pixAng) {
  vec4 acc = vec4(0.0);
  bool fv = uMode == 6;
  for (int i = 0; i < 16; i++) {
    if (i >= uLoopN) break;
    vec4 bnd = texelFetch(uLoops, ivec2(LSEG + 1, i), 0);
    vec3 oc = bnd.xyz - ro;
    float tc = dot(oc, rd);
    vec3 dv = oc - tc * rd;
    if (dot(dv, dv) > bnd.w * bnd.w || tc < -bnd.w) continue;
    vec4 pr = texelFetch(uLoops, ivec2(LSEG + 2, i), 0);   // half-width, twist turns, brightness, kind
    vec4 p2 = texelFetch(uLoops, ivec2(LSEG + 3, i), 0);   // strand phase, id, flow direction
    float best = 0.0, cov = 0.0, vel = 0.0;
    vec3 bestC = vec3(0.0);
    vec3 P0 = texelFetch(uLoops, ivec2(0, i), 0).xyz;
    for (int j = 0; j < LSEG; j++) {
      vec3 P1 = texelFetch(uLoops, ivec2(j + 1, i), 0).xyz;
      vec3 u = P1 - P0, w0 = ro - P0;
      float b = dot(rd, u), c = dot(u, u), d = dot(rd, w0), e = dot(u, w0);
      float s = clamp((e - d * b) / max(c - b * b, 1e-9), 0.0, 1.0);
      float t = s * b - d;
      if (t > 0.0 && t < tMax) {
        vec3 dist = w0 + t * rd - s * u;
        float S = (float(j) + s) / float(LSEG);
        float sn = sin(PI * S);
        float w = pr.x * (0.75 + 0.5 * sn);
        float wE = max(w, pixAng * t * 0.8);
        float side = dot(dist, cross(rd, u)) < 0.0 ? -1.0 : 1.0;
        float uc = side * length(dist) / wE;
        if (abs(uc) < 3.0) {
          float g = 0.0;
          vec3 gc = vec3(0.0);
          for (int k = 0; k < 3; k++) {
            float ph = 2.0 * PI * (pr.y * S + p2.x) + float(k) * 2.0944;
            float q = (uc - 0.62 * sin(ph)) / (fv ? 0.17 : 0.26);
            float gk = exp(-q * q) * (0.55 + 0.45 * cos(ph));   // the strand in front is the bright one
            g += gk;
            /* field view: every strand its own colour, so the way they
             * wind round each other shows */
            if (fv) gc += gk * hue(p2.y * 0.618 + float(k) * 0.31 + S * 0.12);
          }
          g = 0.55 * g + 0.35 * exp(-uc * uc * 2.0) + 0.18 * exp(-uc * uc * 0.45);   // core glow, then a soft halo
          g *= 0.7 + 0.3 * sin(S * 41.0 + p2.y * 60.0) * sin(S * 17.0 + p2.y * 23.0);   // knots and threads
          g *= smoothstep(0.0, 0.05, S) * (1.0 - smoothstep(0.95, 1.0, S));
          g *= w / wE;                         // thin loops far off dim instead of crawling
          if (g > best) {
            best = g;
            bestC = gc * (w / wE) * smoothstep(0.0, 0.05, S) * (1.0 - smoothstep(0.95, 1.0, S));
            cov = exp(-uc * uc * 1.5) * (w / wE);
            vel = p2.z * dot(normalize(u), -rd) * (0.4 + 0.6 * sn);   // plasma draining foot to foot
          }
        }
      }
      P0 = P1;
    }
    float br = pr.z * (pr.w > 0.5 ? 1.4 : 0.9);
    acc.x += best * br;
    acc.y = max(acc.y, cov * pr.z);
    acc.z += vel * best * br;
    acc.w = max(acc.w, p2.w * best);
    gFC += bestC * (0.6 + 0.4 * min(br, 2.0));
  }
  return acc;
}

vec3 composeLoops(vec3 col, vec4 L, bool onDisc) {
  float e = L.x, cov = clamp(L.y, 0.0, 1.0);
  if (e <= 0.0 && cov <= 0.0) return col;
  if (uMode == 4) {
    float v = clamp(L.z / max(e, 1e-4) * 0.9 * uEnhance, -1.0, 1.0);
    vec3 vc = v > 0.0 ? mix(vec3(0.42), vec3(0.15, 0.4, 1.0), v) : mix(vec3(0.42), vec3(1.0, 0.22, 0.12), -v);
    return mix(col, vc, clamp(e * 1.4, 0.0, 1.0));
  }
  if (uMode == 6) return col * (1.0 - 0.55 * cov) + gFC * 1.1;
  vec3 tint; float k;
  if (uMode == 5) return col + TINT_X * e * (uKind == 2 ? 0.5 : 1.4);   // loops shine in X-rays, on the disc too
  if (uMode == 3) { tint = TINT_HA; k = 1.0; }
  else if (uMode == 7) { tint = TINT_HG; k = 0.7; }
  else if (uMode == 8) { tint = TINT_UV; k = 1.2; }
  else if (uMode == 2) { tint = TINT_CAK; k = 0.6; }
  else if (uMode == 1) { tint = TINT_NIR; k = 0.15; }
  else if (uKind == 2) { tint = vec3(0.65, 0.78, 1.0); k = 0.35; }
  else { tint = mix(centreRGB(), vec3(1.0, 0.45, 0.55), 0.6); k = 0.35; }   // brightened: real ones need an eclipse
  tint = mix(tint, vec3(1.0, 0.95, 0.9), clamp(L.w * 0.5, 0.0, 0.8));      // flaring loops run white-hot
  if (onDisc) {
    /* Against the disc the cool plasma absorbs in the chromospheric lines
     * (a dark filament) and all but vanishes in the continuum. */
    float absorb = uMode == 3 ? 0.6 : (uMode == 2 || uMode == 7 ? 0.45 : 0.06);
    return col * (1.0 - absorb * cov) + tint * e * k * 0.12;
  }
  return col + tint * e * k;
}

/* NEUTRON STAR LIGHT BENDING (Beloborodov 2002): a ray leaving the surface
 * at angle alpha to the normal arrives as if from a point psi round the
 * star, with 1 - cos(alpha) = (1 - cos(psi))(1 - u). The star looks a
 * quarter bigger and you see round its back: about three-quarters of the
 * surface at once. Treats the camera as far away. */
bool hitNS(vec3 ro, vec3 rd, out vec3 n, out float mu) {
  float dr = dot(ro, rd);
  if (dr > 0.0) return false;
  float k = 1.0 - uLensU;
  float sa2 = (dot(ro, ro) - dr * dr) * k;
  if (sa2 >= 1.0) return false;
  mu = sqrt(1.0 - sa2);
  float cpsi = 1.0 - (1.0 - mu) / k;
  float spsi = sqrt(max(0.0, 1.0 - cpsi * cpsi));
  vec3 c = normalize(ro);
  vec3 q = ro - dr * rd;
  vec3 qn = q - dot(q, c) * c;
  qn = dot(qn, qn) > 1e-14 ? normalize(qn) : vec3(0.0);
  n = cpsi * c + spsi * qn;
  return true;
}

/* Background stars: only drawn round the neutron star, where the bending
 * of their light is the point. */
vec3 starfield(vec3 d) {
  vec3 p = d * 150.0, i = floor(p);
  vec3 h = hash3(i + 3000.0);
  if (h.x < 0.986) return vec3(0.0);
  vec3 c = i + 0.5 + 0.6 * (h.yzx - 0.5);
  vec3 q = p - c; q -= d * dot(q, d);
  float g = exp(-dot(q, q) * 30.0) * (0.15 + 0.85 * h.y * h.y);
  return g * mix(vec3(1.0, 0.8, 0.6), vec3(0.7, 0.8, 1.0), h.z);
}

/* Pulsar beams along the magnetic axis. Drawn as glowing cones for the
 * effect; real beams only show when they sweep across you, which is the
 * flash added in main(). */
float beams(vec3 ro, vec3 rd, float tMax, vec3 m) {
  float b = dot(rd, m), d = dot(rd, ro), e = dot(m, ro);
  float den = 1.0 - b * b;
  if (den < 1e-5) return 0.0;
  float s = (e - d * b) / den, t = s * b - d;
  if (t <= 0.0 || t > tMax) return 0.0;
  float as = abs(s);
  vec3 dist = ro + t * rd - s * m;
  float wid = 0.13 * as;
  return exp(-dot(dist, dist) / (wid * wid)) * exp(-as / 30.0) * smoothstep(1.3, 3.0, as);
}

/* Beyond the limb: corona glow in white light, spicules and prominences
 * in the chromospheric lines. hh is height above the surface in radii. */
vec3 offLimb(vec3 qn, float hh, float footR) {
  hh = max(hh, 0.0);
  vec3 qb = uSpin * qn;
  if (uKind > 0) return vec3(0.0);
  if (uMode == 5) return TINT_X * (0.35 * (0.15 + 1.5 * uAct) * uConv + 0.06 * uFlareSum) * exp(-hh * 5.0);
  if (uMode == 0) return centreRGB() * (0.012 * exp(-hh * 40.0) + 0.006 * exp(-hh * 3.0));
  if (uMode == 1) return TINT_NIR * 0.05 * exp(-hh * 10.0);
  if (uMode == 4 || uMode == 6) return vec3(0.0);
  vec3 tint = uMode == 3 ? TINT_HA : uMode == 7 ? TINT_HG : uMode == 8 ? TINT_UV : TINT_CAK;
  float f = uGranN * 0.4;
  float fade = 1.0 - smoothstep(0.3, 1.0, footR * f);
  float n1 = mix(0.5, vnoise(qb * f + vec3(0.0, uSupPhase * 4.0, 0.0)), fade);
  float top = uChromoH * (0.45 + 1.1 * n1);
  float spic = (1.0 - smoothstep(top * 0.5, top, hh));
  /* Down inside the chromosphere there is no limb to see it against. */
  float inside = smoothstep(uChromoH * 0.6, uChromoH * 2.5, uCamAlt);
  return tint * (uMode == 3 ? 0.75 : uMode == 8 ? 0.6 : 0.4) * spic * inside * uChromo + tint * 0.012 * exp(-hh * 8.0);
}

/* THE FLASH (2026-12-21). Astra, of the viewer: "there is no 'flash' when
 * a flare occurs. Not even in the X-ray." She was right, and it was the
 * model's doing rather than a bug in it: a flare was two ribbons of
 * kernels 0.008 of a radius wide at the loops' feet (flareAt), a tenth
 * hotter than the photosphere, and loops 2.5 times brighter. From any
 * height that shows the star that is a few pixels changing shade. What
 * was missing is the thing a flare IS to anyone watching - the light
 * itself, far brighter than its footprint, swamping what is round it.
 *
 * So: at every flaring region (uFlashAt, one each), light added to the
 * picture by how close this pixel's line of sight passes it. A core that
 * saturates, and a wide skirt (1 + d^2/h^2)^-1.5 - light scattered in the
 * eye, the glass and the instrument, which is what "flash" means. Neither
 * is ever smaller than a few pixels, so the flare of a star seen from an
 * orbit is still a point of light on its disc rather than nothing.
 *
 * By band:
 *   soft X-ray   where flares are measured, and where a detector gives
 *                up: the core burns out, the skirt covers the region, and
 *                a four-armed cross stands on it, longer the bigger the
 *                flare. The cross is the telescope's, not the star's -
 *                the mesh that holds an X-ray filter diffracts a bright
 *                point into it, and every real flare picture has one. A
 *                little of the light fogs the whole frame.
 *   white light  a real flare on a Sun is all but invisible against the
 *                disc, and on a red dwarf it can double the star. So the
 *                flash goes as the strength to the 3/2 here (a C flare is
 *                a bright point, an X flare is a flash) and as (5772/T)^3
 *                (the same blue-white kernel against a dimmer, redder
 *                star). Blue-white, 10,000 K. The power also drops the
 *                post-flare glow, which white light never showed. (It
 *                was the square at first, and a C5 on a Sun came out a
 *                point too faint to call a flash from a full-disc view -
 *                true to the Sun, and no answer to what was asked.)
 *   Ca K, H-a    the ribbons were already the picture; they get a bloom.
 *   near-IR      barely: the photosphere wins at 1.6 microns.
 *   Doppler, field   none. Those are measurements, not light.
 *
 * Shared by the viewer's main() and the game's, so the star out of the
 * canopy flashes where the viewer says it does. World frame, in radii:
 * ro the eye, rd this pixel's ray, pixAng a pixel's angle. */
vec3 flareFlash(vec3 ro, vec3 rd, float pixAng) {
  if (uFlashN <= 0 || uKind > 0 || uMode == 4 || uMode == 6) return vec3(0.0);
  float core = 0.0, halo = 0.0, spike = 0.0, sum = 0.0;
  float rc = 2.5 * uFlareW, rh = 7.0 * uFlareW;
  for (int i = 0; i < 4; i++) {
    if (i >= uFlashN) break;
    float w = uFlashAt[i].w;
    if (uMode == 0) w *= sqrt(w);
    /* v * M is transpose(M) * v: out of the star's frame, and lifted to
     * the loop tops, where the light is. */
    vec3 k = (uFlashAt[i].xyz * uSpin) * 1.015;
    vec3 toEye = ro - k;
    float dist = length(toEye);
    /* Round the limb it fades over a few degrees, not at a line: the
     * loops stand above the surface and are seen a little past it. */
    w *= smoothstep(-0.06, 0.10, dot(k, toEye) / dist);
    float tk = dot(k - ro, rd);
    if (w < 0.002 || tk <= 0.0) continue;
    vec3 dv = ro + tk * rd - k;                 // this ray's miss, radii
    float d2 = dot(dv, dv), px = pixAng * dist;
    core += w * exp(-d2 / (rc * rc + 4.0 * px * px));
    halo += w / pow(1.0 + d2 / (rh * rh + 36.0 * px * px), 1.5);
    if (uMode == 5) {
      float dx = dot(dv, uRight), dy = dot(dv, uUp);
      float a = (dx + dy) * 0.7071, b = (dx - dy) * 0.7071;
      float th = max(0.3 * rc, 1.2 * px), len = rh * (1.5 + 2.5 * min(w, 4.0));
      spike += w * 0.5 * (exp(-b * b / (th * th)) * exp(-abs(a) / len) + exp(-a * a / (th * th)) * exp(-abs(b) / len));
    }
    sum += w;
  }
  if (sum <= 0.0) return vec3(0.0);
  if (uMode == 5) return TINT_X * (3.0 * core + 0.8 * halo + 1.1 * spike + 0.012 * min(sum, 12.0));
  if (uMode == 0) return vec3(0.80, 0.88, 1.0) * clamp(pow(5772.0 / uTeff, 3.0), 0.4, 10.0) * (1.1 * core + 0.14 * halo);
  if (uMode == 1) return TINT_NIR * 0.25 * core;
  if (uMode == 8) return TINT_UV * (2.2 * core + 0.5 * halo);
  return (uMode == 3 ? TINT_HA : uMode == 7 ? 0.8 * TINT_HG : TINT_CAK) * uChromo * (1.4 * core + 0.3 * halo);
}
`;

  /* The game's main(): the same impostor quad the planets use (gl.js
   * VERT_BODY), a ray per pixel from the game's camera, the star at the
   * origin in units of its own radius. The colour is the game's own star
   * colour (whitening toward the middle of the disc, as it always was),
   * multiplied by what the surface model says this pixel is doing:
   * granules, spots, faculae, flare ribbons, and limb darkening. */
  var GLSL_GAME_MAIN = `
in vec2 vDisc;
in vec2 vPx;
uniform vec2 uScreenPx;
uniform float uFlen;
uniform vec3 uRelKm;            // eye to the star's centre, km
uniform float uRkm;             // its radius, km
uniform float uPad;             // how far out the corona is drawn, radii
uniform vec3 uColor;            // the game's colour for this star
uniform float uVeil;            // how much of the sky an overcast hides
uniform float uNear, uInvLogRange;
float encodeDepth(float d) {
  return clamp(log2(max(uNear, d) / uNear) * uInvLogRange, 0.0, 1.0);
}
void main() {
  vec3 rd = normalize(uRight * (vPx.x - uScreenPx.x) + uUp * (uScreenPx.y - vPx.y) + uFwd * uFlen);
  vec3 ro = -uRelKm / uRkm;
  float b = dot(ro, rd), c = dot(ro, ro) - 1.0, disc = b * b - c;
  if (b > 0.0 && c > 0.0) discard;                // the star is behind the eye
  float tc = max(-b, 0.0);
  vec3 q = ro + tc * rd;
  float rr = length(q);
  float pixAng = 1.0 / uFlen;
  float t = -b - sqrt(max(disc, 0.0));
  bool hit = disc > 0.0 && t > 0.0;
  if (c < 0.0) discard;                           // inside the star: nothing sensible to draw
  /* Past the corona's edge a ray that misses the disc is thrown away -
   * and it used to be thrown away only AFTER every loop had been traced
   * along it, below. Asked first (2026-12-22), so the corners of the
   * square the star is drawn on cost one test each instead of the loop
   * march. Same picture: nothing below runs for these pixels anyway. */
  if (!hit && rr > uPad) discard;
  vec4 L = uLoopN > 0 ? loops(uSpin * ro, uSpin * rd, hit ? t : 1e6, pixAng) : vec4(0.0);
  if (hit) {
    vec3 n = normalize(ro + t * rd);
    float mu = max(dot(n, -rd), 0.0);
    float foot = pixAng * t / max(mu, 0.06);
    vec3 s = surface(uSpin * n, rd, mu, foot);
    vec3 cOld = mix(uColor, vec3(1.0), pow(mu, 1.6) * 0.85);
    vec3 col = cOld * s;
    col = composeLoops(col, L, true);
    col += flareFlash(ro, rd, pixAng);             // the flash itself (2026-12-21)
    gl_FragDepth = encodeDepth(dot(rd * t * uRkm, uFwd));
    frag = vec4(col, 1.0) * (1.0 - uVeil);         // premultiplied (gl.js blends ONE, 1 - alpha)
    return;
  }
  if (rr > uPad) discard;
  float g = exp(-(rr - 1.0) * 2.2) * 0.55;
  /* The corona the game always drew (colour g over 1 - g), plus whatever
   * loops and prominences stand here, added on top. */
  vec3 E = composeLoops(uColor * g * g, L, false);
  E += flareFlash(ro, rd, pixAng);                 // and its skirt, off the limb
  if (max(E.r, max(E.g, E.b)) < 0.002) discard;
  /* On this pixel's ray, not at the star's centre, which can be behind the
   * eye while its limb is on the screen (see the halo in gl.js FRAG_BODY). */
  gl_FragDepth = encodeDepth(tc * uRkm * dot(rd, uFwd));
  frag = vec4(E, g) * (1.0 - uVeil);
}
`;

  /* ---- THE GAME'S STARS ---------------------------------------------------
   * The game's star body (generate.js) carries mass, radius, temperature,
   * colour and metallicity. What the surface also needs (an age, where its
   * spots and loops are) is drawn from a hash of the star itself, so it
   * consumes no draw from any generator stream (CLAUDE.md doctrine 2) and
   * is the same every visit (doctrine 1). Built once per star and kept. */
  var M_SUN_KG = 1.98892e30;
  var cache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /* A game star body as plain numbers: what forBody builds the surface
   * from, and what the galaxy map's close-up viewer (src/starview.html,
   * 2026-12-18) is handed, so the two cannot disagree about a star's age,
   * where its spots are or when it next flares. Astra: the viewer should
   * show "the real data on actual stars". Plain JSON on purpose: it
   * crosses into the viewer's own page in a URL. The hash's draws are in
   * the order forBody always made them (age, then the surface offsets), so
   * every star looks as it did before this was split out. Remnants get
   * an answer here too, for the viewer; forBody still declines them. */
  function gameParams(b) {
    if (!b || b.kind !== 'star') return null;
    var m = (b.mass || M_SUN_KG) / M_SUN_KG;
    var seed = hashString('star-surface|' + b.name + '|' + b.temp + '|' + Math.round(m * 1e4));
    var r = new RNG(seed);
    var tMS = lifetimeGyr(m), giant = b.exotic === 'giant';
    var ageGyr = 0.3 + r.next() * (Math.min(tMS * 0.95, 13.2) - 0.3);
    var surf = [r.next() * 1000, r.next() * 1000, r.next() * 1000];
    var p = {
      name: b.name, cls: b.type || '', color: b.color || '#ffffff', exotic: b.exotic || null,
      exoticLabel: b.exoticLabel || '', mass: m, temp: b.temp || 5772,
      ageFrac: giant ? 1.12 : ageGyr / tMS, giant: giant,
      R: b.radius || R_SUN * Math.pow(m, 0.8), Tfix: b.temp || 0,
      feh: b.metallicity || 0, surface: surf, fossil: fossilFromSeed(seed)
    };
    /* THE ODDER SUNS (2026-12-22, generate.js VARIANTS). The galaxy now
     * says which stars are Ap stars, subgiants, old halo stars and which
     * white dwarfs are polluted or magnetic, so the close-up follows it:
     * only an Ap star carries a strong fossil field (the hash's own one in
     * seven gave other A stars one the chart never mentioned); a subgiant
     * is just past the main sequence; a halo star is as old as the chart
     * says. No new draws, so every other star looks as it did. */
    var vd = b.variantData || {};
    if (b.variant === 'Ap') p.fossil = { B: vd.fieldG, tilt: vd.tilt * Math.PI / 180, az: vd.az * Math.PI / 180 };
    else if (p.fossil.B > 100) p.fossil = { B: 0.5 + p.fossil.B % 20, tilt: p.fossil.tilt % (Math.PI / 6), az: p.fossil.az };
    if (b.variant === 'subgiant') p.ageFrac = 1 + (vd.past || 0.02);
    if (b.variant === 'halo') p.ageFrac = Math.min(0.95, vd.ageGyr / tMS);
    if (b.exotic === 'wd') p.wd = { polluted: b.variant === 'polluted', B: b.variant === 'magwd' ? vd.fieldG : 0 };
    if (b.variant) { p.variant = b.variant; p.variantLabel = b.variantLabel || ''; }
    /* A pulsar's spin: the game does not carry one, so the hash gives it,
     * after every draw above (30 ms to 8 s, log-even). */
    if (p.exotic === 'ns') {
      p.period = Math.pow(10, -1.5 + r.next() * 2.4);
      /* and its field, an ordinary pulsar's 10^11 to 10^13 gauss. */
      p.nsField = { B: Math.pow(10, 11 + r.next() * 2), tilt: (10 + r.next() * 70) * Math.PI / 180, az: r.next() * Math.PI * 2 };
    } else if (p.exotic === 'mag') {
      /* A MAGNETAR (2026-12-20). This viewer was written when the game had
       * none, and stars as engines brought six to every galaxy (stellar.js,
       * exotic 'mag'). The viewer already draws one: a neutron star whose
       * field is past 4.4e13 gauss (starview.html isMagnetar). So a game
       * magnetar goes over as a neutron star with a magnetar's field,
       * 10^14 to 10^15 gauss, and its spin is the one stellar.js gives it
       * (2-12 s) so the viewer and the flight view agree. Its own branch,
       * after every draw above, so no pulsar or ordinary star changes. */
      var prof = global.Stellar && global.Stellar.profile ? global.Stellar.profile(b) : null;
      p.period = 2 + 10 * r.next();                 // drawn either way, so the field's draws never shift
      if (prof && prof.rotDays) p.period = prof.rotDays * 86400;
      p.nsField = { B: Math.pow(10, 14 + r.next()), tilt: (10 + r.next() * 70) * Math.PI / 180, az: r.next() * Math.PI * 2 };
    }
    return p;
  }

  /* derive() for a game star: the generator's own size and temperature,
   * and a giant spun down by its swelling. */
  function deriveGame(p) {
    var D = derive({ mass: p.mass, temp: p.temp, ageFrac: p.ageFrac, R: p.R, Tfix: p.Tfix });
    if (p.giant) {
      /* A giant has swollen and spun down; the generator gave it its size. */
      D.Prot = Math.min(3000, 25 * Math.pow(D.Rs, 2) / 4);
      D.act *= 0.3;
      D.vEq = 2 * Math.PI * D.R / (D.Prot * 86400);
    }
    return D;
  }

  /* The surface's loops for a star: fossil-field clouds on a star with no
   * convective envelope, wound-up arcades on one that has it. */
  function loopsFor(D, surf, fos) {
    return D.conv < 0.1 ? fossilLoops(fos, D) : buildLoops(Math.floor(surf[0] * 1000 + surf[1] * 7), D);
  }

  function forBody(b) {
    /* A magnetar ('mag', stellar.js) is a neutron star too: no convection
     * to model, and its own drawing in gl.js (FRAG_STELLAR). */
    if (!b || b.kind !== 'star' || b.exotic === 'wd' || b.exotic === 'ns' || b.exotic === 'mag') return null;
    var c = cache && cache.get(b);
    if (c) return c;
    var p = gameParams(b);
    var st = { mass: p.mass, temp: p.temp, ageFrac: p.ageFrac, R: p.R, Tfix: p.Tfix };
    var D = deriveGame(p);
    var loops = loopsFor(D, p.surface, p.fossil);
    c = { D: D, st: st, surf: p.surface, loops: loops, fos: p.fossil, feh: p.feh,
          buf: null, fl: flareBuf(), spin: 0 };
    if (cache) cache.set(b, c);
    return c;
  }

  /* Everything the shader needs for star c at game time t (s), worked out
   * in double precision here so the shader never sees a large number. The
   * star's pole is the game's +z (the system's own north, which is how
   * gl.js spinOf poles an unspun body). */
  function frameFor(c, t) {
    var D = c.D;
    var spin = (2 * Math.PI * t / (D.Prot * 86400)) % (2 * Math.PI);
    var cs = Math.cos(spin), sn = Math.sin(spin);
    /* world -> body: the game's z is the model's pole (its y), then the
     * spin about it, the same sense as the test page's. Rows
     * (cs, -sn, 0), (0, 0, 1), (-sn, -cs, 0); determinant +1. Written
     * column by column for uniformMatrix3fv. */
    var M = [cs, 0, -sn,   -sn, 0, -cs,   0, 1, 0];
    c.buf = loopTexture(c.loops, t, c.buf, c.fl);
    var Ls = 30 * 86400, fr = ((t / Ls) % 1 + 1) % 1, fr2 = (fr + 0.5) % 1;
    var aO = diffAlpha(D) * 2 * Math.PI / (D.Prot * 86400);
    return {
      spinM: M,
      phase: (t / D.tau) % 4096, supPhase: (t / D.tauS) % 4096,
      spotPhase: (t / (86400 * 20)) % 4096 * 0.05,
      dr: [-aO * fr * Ls, -aO * fr2 * Ls, 1 - Math.abs(2 * fr - 1), 0],
      chromo: (1 - smooth(6500, 8000, D.T)) * (1 + 0.8 * (1 - smooth(3500, 5000, D.T))),
      amp: D.amp * Math.max(0.6, 1 - 0.15 * c.feh),
      flareW: 0.008 * Math.min(1.6, Math.max(0.6, R_SUN / D.R)),
      flareSum: Math.min(c.fl.sum, 3)
    };
  }


  var Star = {
    R_SUN: R_SUN, STAR_CLASSES: STAR_CLASSES, BEYOND: BEYOND,
    RNG: RNG, starPreview: starPreview, starFromSeed: starFromSeed,
    classForMass: classForMass, colorForTemp: colorForTemp, classForTemp: classForTemp, tempFor: tempFor, derive: derive,
    lifetimeGyr: lifetimeGyr, evolve: evolve,
    buildLoops: buildLoops, metalFromSeed: metalFromSeed, isotopesFromSeed: isotopesFromSeed, isotopeLeft: isotopeLeft,
    fossilFromSeed: fossilFromSeed, fossilLoops: fossilLoops,
    GLSL_CORE: GLSL_CORE, GLSL_GAME_MAIN: GLSL_GAME_MAIN, forBody: forBody, gameParams: gameParams, deriveGame: deriveGame, loopsFor: loopsFor, frameFor: frameFor,
    diffAlpha: diffAlpha, spinY: spinY, regionState: regionState, flareClass: flareClass, nextFlares: nextFlares, flareBuf: flareBuf, FL_MAX: FL_MAX, FLASH_MAX: FLASH_MAX, flashPeak: flashPeak, spectrumLines: spectrumLines, loopTexture: loopTexture, LOOP_MAX: LOOP_MAX, LOOP_SEG: LOOP_SEG, LOOP_W: LOOP_W
  };
  global.StarSurface = Star;
  if (typeof module !== 'undefined' && module.exports) module.exports = Star;
})(typeof window !== 'undefined' ? window : globalThis);

