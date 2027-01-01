/* survey.js — what is under the ground, and how much of it you have mapped.
 *
 * Rung 1 of the mining ladder (claude/mining-and-survey.md). Astra
 * suggested (2026-10-15) some form of planet scan for minerals and mining.
 * Agreed the same night: deposits are seed data;
 * coverage is your ground track; a survey is dated; surveys sell.
 *
 * DEPOSITS ARE SEED DATA, AND THEY DRAW NOTHING. Every grade below is a
 * hash of the star, the body and the commodity, so the same galaxy always
 * has the same ore under the same mountain and no other number in the
 * generator moves to make room for it. Then the world's EXISTING industry
 * is read back: a mining head on a world means that world is rich in what
 * the head sells, and a refinery on a giant means its hydrogen is worth
 * skimming. A survey therefore explains why a port is where it is, instead
 * of contradicting it.
 *
 * COVERAGE IS YOUR GROUND TRACK. A world's surface is a grid of latitude
 * bands by longitude sectors in its own spin frame; the survey instrument
 * sees a swath around the point beneath you, and the world turns under
 * you. An equatorial orbit maps a band. A polar orbit, given enough
 * revolutions, maps everything. Nothing is invented: the cells you have
 * flown over are the cells you know.
 *
 * Under time warp a frame can be several orbits long, so the step does not
 * mark the point it lands on - it walks the arc the orbit swept, rotated
 * back from where the ship is now about its own angular momentum, with the
 * world's spin taken off each sample. Warping through a survey maps what
 * flying it would have.
 */
(function (global) {
  'use strict';

  /* ---- the commodities a survey reports ------------------------------- */
  var CIDS = ['ores', 'rare', 'fissile', 'water', 'hydrogen'];

  /* WHICH INSTRUMENT READS WHICH CLASS (Astra, 2026-10-15): "a grade 1
   * scanner tells you where low grade minerals are, and grade 2 will tell
   * you where fissiles are, and a grade 3 tells you where precious metals
   * are." Cumulative - grade 3 reads all three - and physically honest:
   * bulk ore and ice show in reflected light, fissiles announce themselves
   * in gamma, and trace metals hide in ordinary rock until the deepest
   * instrument resolves them. Grade 3 is also the one that gives tonnes.
   *
   * A record keeps one coverage per class: cells/cov (every grade),
   * cellsF/covF (grade 2 and up), cells2/cov2 (grade 3, the array; the name
   * is older than the middle grade). */
  var CLASS = { ores: 1, water: 1, hydrogen: 1, fissile: 2, rare: 3 };
  var TOP = 3;
  function classOf(cid) { return CLASS[cid] || 1; }
  var NAMES = { ores: 'Metal ores', rare: 'Rare metals', fissile: 'Fissiles',
                water: 'Water ice', hydrogen: 'Hydrogen' };

  /* ---- WHAT THE STAR SAYS ABOUT THE GROUND (2026-12-17) -----------------
   * A system's worlds are made of the cloud its star was made of, so the
   * star's metallicity ([Fe/H], generate.js metallicityOf) is a reading of
   * every world's ground before you get there. Astra: "metallicity can tell
   * a player exactly how rich the ore and of what type". So it moves both:
   *
   *   GRADE: ten to the (gain x [Fe/H]). Bulk ore follows iron, gain 0.8.
   *     Rare metals follow it harder, 1.2 - the heavy elements are built by
   *     the generations of stars that also made the iron, and planet
   *     formation itself prefers metal-rich clouds. Fissiles, 1.0. So a
   *     +0.3 star's worlds carry about 1.7x the ore and 2.3x the precious
   *     metal of the Sun's, and a -0.5 star's a third and a quarter.
   *   PRESENCE: whether a world has rare metals or fissiles at all, its
   *     chance scaled by ten to the (0.6 or 0.5 x [Fe/H]). Same hash, a
   *     moved threshold, so a rich star adds deposits and a poor one takes
   *     them away, and none is ever re-rolled.
   *   A NEUTRON STAR'S SYSTEM was salted by the supernova that made it, and
   *     the r-process makes exactly what is scarce: gold, platinum,
   *     uranium. Twice the rare and fissile grade, half again the chance.
   *
   * Water and hydrogen do not care. Nothing is ever graded past 0.95. A
   * world with a mine already on it still reads at least what the mine
   * produces (bodyDeposits' port floor runs after this). */
  var FEH_GAIN = { ores: 0.8, rare: 1.2, fissile: 1.0 };
  var FEH_PRESENCE = { rare: 0.6, fissile: 0.5 };
  var RPROCESS = { rare: 2.0, fissile: 2.0 }, RPROCESS_PRESENCE = 1.5;
  var GRADE_CAP = 0.95;
  /* A magnetar (2026-12-16) is a neutron star too, and its supernova salted
   * its system the same way. */
  function rprocess(exotic) { return exotic === 'ns' || exotic === 'mag'; }
  function metalFactor(feh, cid, exotic) {
    var k = FEH_GAIN[cid];
    if (!k) return 1;
    var f = Math.pow(10, k * (feh || 0));
    if (rprocess(exotic) && RPROCESS[cid]) f *= RPROCESS[cid];
    return f;
  }
  function presenceOf(p, cid, feh, exotic) {
    var k = FEH_PRESENCE[cid];
    if (!k || p >= 1) return p;
    var q = p * Math.pow(10, k * (feh || 0));
    if (rprocess(exotic) && RPROCESS[cid]) q *= RPROCESS_PRESENCE;
    return Math.min(1, q);
  }
  function metalGrade(g, cid, feh, exotic) {
    return Math.min(GRADE_CAP, g * metalFactor(feh, cid, exotic));
  }
  /* The line a star map, a jump plan and a survey print. */
  function metallicityWord(feh) {
    return feh >= 0.25 ? 'metal-rich' : feh >= 0.08 ? 'slightly metal-rich'
         : feh > -0.08 ? 'solar' : feh > -0.30 ? 'metal-poor' : 'very metal-poor';
  }
  function fmtFeh(feh) { return (feh >= 0 ? '+' : '\u2212') + Math.abs(feh || 0).toFixed(2); }
  function metallicityReading(feh, exotic) {
    feh = feh || 0;
    var x = function (cid) { var f = metalFactor(feh, cid, exotic); return '\u00d7' + (f >= 10 ? f.toFixed(0) : f.toFixed(1)); };
    return {
      feh: feh, word: metallicityWord(feh),
      ores: metalFactor(feh, 'ores', exotic), rare: metalFactor(feh, 'rare', exotic),
      fissile: metalFactor(feh, 'fissile', exotic), rprocess: rprocess(exotic),
      short: '[Fe/H] ' + fmtFeh(feh) + ' ' + metallicityWord(feh),
      line: '[Fe/H] ' + fmtFeh(feh) + '  ' + metallicityWord(feh) + ':  ore ' + x('ores') +
            '  rare ' + x('rare') + '  fissile ' + x('fissile') + (rprocess(exotic) ? '  (r-process)' : '')
    };
  }
  function fehOf(sys) {
    if (!sys) return { feh: 0, exotic: null };
    var f = typeof sys.metallicity === 'number' ? sys.metallicity
          : (sys.root && typeof sys.root.metallicity === 'number' ? sys.root.metallicity : 0);
    return { feh: f, exotic: sys.exotic || (sys.root && sys.root.exotic) || null };
  }

  /* Per world type: [chance it is there at all, low grade, high grade]. */
  var TABLE = {
    molten:   { ores: [1, 0.40, 0.90], rare: [0.60, 0.10, 0.50], fissile: [0.50, 0.10, 0.40] },
    rocky:    { ores: [1, 0.30, 0.80], rare: [0.50, 0.05, 0.35], fissile: [0.35, 0.05, 0.30], water: [0.20, 0.00, 0.10] },
    desert:   { ores: [1, 0.20, 0.60], rare: [0.30, 0.02, 0.20], fissile: [0.25, 0.02, 0.20], water: [0.6, 0.02, 0.15] },
    terran:   { ores: [1, 0.15, 0.50], rare: [0.30, 0.02, 0.15], fissile: [0.20, 0.02, 0.15], water: [1, 0.30, 0.90] },
    ocean:    { ores: [1, 0.10, 0.40], rare: [0.25, 0.02, 0.12], fissile: [0.15, 0.02, 0.12], water: [1, 0.60, 0.95] },
    tundra:   { ores: [1, 0.15, 0.50], rare: [0.30, 0.02, 0.15], fissile: [0.20, 0.02, 0.15], water: [1, 0.40, 0.80] },
    iceball:  { ores: [0.8, 0.05, 0.30], rare: [0.20, 0.00, 0.10], water: [1, 0.60, 0.95] },
    iceGiant: { hydrogen: [1, 0.35, 0.70], water: [1, 0.30, 0.70] },
    gasGiant: { hydrogen: [1, 0.60, 0.95] },
    rockyMoon:{ ores: [1, 0.25, 0.75], rare: [0.45, 0.05, 0.35], fissile: [0.30, 0.05, 0.30], water: [0.15, 0.00, 0.10] },
    iceMoon:  { ores: [0.7, 0.05, 0.25], rare: [0.15, 0.00, 0.10], water: [1, 0.60, 0.95] }
  };

  /* FNV-1a, to [0, 1). No rng is touched. */
  function hash01(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  }

  function typeKey(body) {
    if (body.kind === 'moon') return /ice/i.test(body.typeName || '') ? 'iceMoon' : 'rockyMoon';
    return TABLE[body.type] ? body.type : 'rocky';
  }

  function portsOn(body, sys) {
    var out = [];
    (sys.bodies || []).forEach(function (b) {
      if (b.kind !== 'station') return;
      var host = b.parentBody ? (b.parentBody.id || b.parentBody) : (b.orbit && b.orbit.parent);
      if (host === body.id) out.push(b);
    });
    return out;
  }
  /* GROUND PORTS YOU HAVE IMAGED (2026-12-14). Astra: "I want on the
   * planetary survey for the ports that exist to be visible" - by radar
   * (synthetic aperture: sees through cloud and night, and metal and hard
   * corners come back bright). Until a dedicated radar instrument exists,
   * the survey's own ground track stands in for it: a surface port shows
   * once a cell it stands in has been covered by any instrument (ore or
   * magnetometer). Uncovered ground shows nothing, the survey's standing
   * rule. Returns [{ port, lat, lon }] for this body, from this record. */
  function groundPorts(body, sys, rec) {
    if (!body || !sys || !rec) return [];
    var a = cellsOf(rec, 'cells'), m = rec.cellsM ? cellsOf(rec, 'cellsM') : null;
    return portsOn(body, sys).filter(function (p) {
      if (!p.surface || typeof p.lat !== 'number' || typeof p.lon !== 'number') return false;
      var c = cellOfLatLon(p.lat, p.lon);
      return !!(a[c] || (m && m[c]));
    }).map(function (p) { return { port: p, lat: p.lat, lon: p.lon }; });
  }

  function roleOf(port) {
    var m = port.market;
    return m && (m.role || m.roleId) || null;
  }

  /* Tonnage scale for a body, in megatonnes per unit grade: what a mining
   * concern could plausibly take out of its accessible crust, not the mass
   * of the planet. Grows with surface area, so a moon is a small find. */
  function tonnageScale(body) {
    var rk = Math.max(50, body.radius || 1000) / 1000;
    /* About a gigatonne for a rich Earth-sized world: enough that a single
     * drone never dents it, small enough that a mining head working it for
     * decades shows on a fresh survey (G.extracted). */
    return 40 * rk * rk;
  }

  /* Deposits on a planet or moon. */
  function bodyDeposits(body, sys) {
    var key = typeKey(body), row = TABLE[key] || TABLE.rocky;
    var star = sys.star ? sys.star.id : (sys.root && sys.root.id) || '';
    var tag = (sys.seedTag || sys.name || star) + '|' + body.id + '|';
    var g = {}, fe = fehOf(sys);
    CIDS.forEach(function (cid) {
      var r = row[cid];
      if (!r) return;
      if (hash01(tag + cid + ':p') >= presenceOf(r[0], cid, fe.feh, fe.exotic)) return;
      g[cid] = metalGrade(r[1] + (r[2] - r[1]) * hash01(tag + cid + ':g'), cid, fe.feh, fe.exotic);
    });
    /* THE INDUSTRY ALREADY HERE agrees with the survey. */
    portsOn(body, sys).forEach(function (p) {
      var role = roleOf(p);
      if (role === 'mining') {
        var best = null, bp = -1;
        var rows = (p.market && p.market.rows) || {};
        ['ores', 'rare', 'fissile'].forEach(function (cid) {
          var prod = rows[cid] ? (rows[cid].prod || 0) : 0;
          if (prod > bp) { bp = prod; best = cid; }
        });
        best = best || 'ores';
        g[best] = Math.max(g[best] || 0, 0.7 + 0.25 * hash01(tag + 'mine'));
      }
      if (role === 'refinery' || p.plant === 'skimmer' || p.plant === 'refinery') {
        g.hydrogen = Math.max(g.hydrogen || 0, 0.8);
      }
    });
    var scale = tonnageScale(body);
    var giant = key === 'gasGiant' || key === 'iceGiant';
    return CIDS.filter(function (cid) { return g[cid] > 0.005; }).map(function (cid) {
      return { cid: cid, name: NAMES[cid], grade: g[cid],
               /* A giant's hydrogen is the atmosphere: no bottom to it. */
               tonnes: (giant && cid === 'hydrogen') ? Infinity : Math.round(g[cid] * scale * 1e6) };
    });
  }

  /* Deposits in a belt, from the composition the belt already carries. */
  function beltDeposits(belt) {
    var ice = belt.ice || 0, metal = belt.metal || 0;
    var n = (belt.fields && belt.fields.length) || 1;
    var scale = 60 * n;           // Mt per unit grade, the belt's fields together
    var tag = (belt.id || belt.name) + '|';
    var feh = belt.metallicity || 0, exo = belt.exotic || null;
    var g = { ores: metalGrade(Math.max(0, (1 - ice) * (0.4 + 0.4 * hash01(tag + 'o'))), 'ores', feh, exo),
              rare: Math.min(0.9, metalGrade(metal * (1.0 + 0.6 * hash01(tag + 'r')), 'rare', feh, exo)),
              water: ice,
              fissile: hash01(tag + 'fp') < presenceOf(0.25, 'fissile', feh, exo)
                ? metalGrade(0.02 + 0.1 * hash01(tag + 'f'), 'fissile', feh, exo) : 0 };
    /* A magnetar's remnant belt (Rings.debris) carries its own boost on top.
     * Absent on every belt that already existed, so none of them reads
     * otherwise. */
    var bx = belt.boost;
    if (bx) {
      g.rare = Math.min(GRADE_CAP, g.rare + (bx.rare || 0));
      g.ores = Math.min(GRADE_CAP, g.ores + (bx.ores || 0));
      g.fissile = Math.min(GRADE_CAP, Math.max(g.fissile, bx.fissile || 0));
    }
    return CIDS.filter(function (cid) { return g[cid] > 0.005; }).map(function (cid) {
      return { cid: cid, name: NAMES[cid], grade: g[cid], tonnes: Math.round(g[cid] * scale * 1e6) };
    });
  }

  /* Deposits in a planet's ring: ice, mostly; dark rock where it is old. */
  function ringDeposits(planet) {
    var R = planet.ring || {};
    var ice = typeof R.ice === 'number' ? R.ice : (R.rocky ? 0.25 : 0.85);
    var span = Math.max(0, (R.outer || 0) - (R.inner || 0)) / 1000;
    var scale = 200 * Math.max(1, span / 10);
    var out = [{ cid: 'water', name: NAMES.water, grade: ice, tonnes: Math.round(ice * scale * 1e6) }];
    var og = metalGrade((1 - ice) * 0.5, 'ores', R.metallicity || 0, R.exotic || null);
    if (ice < 0.9) out.push({ cid: 'ores', name: NAMES.ores, grade: og,
                              tonnes: Math.round(og * scale * 1e6) });
    return out;
  }

  /* What a survey target holds, pristine. Depletion by extraction is the
   * ledger G.extracted (filled by the later rungs) - see remaining(). */
  function deposits(target, sys) {
    if (!target) return [];
    if (target.kind === 'belt' || target.kind === 'trojan') return beltDeposits(target);
    if (target.kind === 'ring') return ringDeposits(target.planet);
    return bodyDeposits(target, sys);
  }

  /* ---- WHERE ON THE WORLD IT IS (2026-10-25) ------------------------------
   *
   * Astra: "planets should have mineral deposits which are location-based,
   * where you might find metals/precious metals in some ratio in one
   * place, water where there's water on the surface, fissiles show up with
   * the gamma spectrometer, and so on."
   *
   * A world's grade (bodyDeposits, above) is now its BEST ground, and the
   * ground map says where that is: one local grade per survey cell, per
   * commodity. Seed data like the rest - hashes of the star, the world and
   * the commodity, no rng - so the same ore is under the same mountain in
   * every game, and asking draws nothing.
   *
   *   METALS come in provinces: two to five ore bodies, each a patch of the
   *   world with its own centre, size and MIX - one is nearly all base
   *   metal, another carries a good share of precious metal with it. Ore
   *   and rare metals are read off the same provinces, so where you find
   *   one you find the other in that province's ratio. Ore bodies stand on
   *   land where the world has seas (a drone needs ground to stand on).
   *   A surface mining port sits on its world's first province: the mine
   *   is where the ore is.
   *   FISSILES are hotspots - one to three, small - which is why they want
   *   the gamma spectrometer: in reflected light they are ordinary rock.
   *   WATER is where the picture shows it: under the seas and in the ice
   *   caps you can see from orbit (Weather.terrainAt, the shader's own
   *   arithmetic), a little in the ground elsewhere. A molten world's sea
   *   is lava and counts for nothing. An ice world is ice all over. A
   *   tidally locked world's ice is its night side.
   *   HYDROGEN is a giant's air: the same everywhere.
   *
   * Every map's best cell is the world's grade, so nothing anywhere pays
   * more than the world did before; what changed is that most of a world
   * pays less, and you have to find the good ground. */
  var GROUND_CACHE = new WeakMap();
  var ORE_FLOOR = 0.12, RARE_FLOOR = 0.03, FISSILE_FLOOR = 0.02, DAMP_FLOOR = 0.08;

  /* ---- HOW DEEP IT IS (2026-11-12) ---------------------------------------
   * A radius fraction: 1.0 is the surface, 0 the centre. Three bands, and
   * which band a body is in decides who can ever have it:
   *
   *   SHALLOW  0.93-0.99  a drone or a pair of hands can reach it. Every
   *                       province that shows on the surface map is here,
   *                       because something is already mining it.
   *   MID      0.85-0.93  a drilling team's job (see
   *                       claude/drilling-and-ground-ports.md). Reads on a
   *                       gravimeter; nothing else can see it.
   *   DEEP     0.60-0.85  visible as mass and nothing more. Not reachable
   *                       by anything in the game, and meant not to be.
   *
   * The deep population is seeded off its own substream ('grav'), so adding
   * it moves no province, no port, no latitude and no ore. */
  /* Overburden, in km: what you would have to get through to reach it. */
  var COVER_SHALLOW = [0.2, 4], COVER_MID = [4, 30], COVER_DEEP = [30, 300];
  var BAND_REACH = { shallow: 'drone', mid: 'drill', deep: 'none' };

  function bandOf(coverKm) {
    if (coverKm <= COVER_SHALLOW[1]) return 'shallow';
    return coverKm <= COVER_MID[1] ? 'mid' : 'deep';
  }
  function spanAt(span, h) { return span[0] + (span[1] - span[0]) * h; }

  /* Mass concentrations with NO surface expression - the gravimeter's own
   * quarry. Nought to three per world, each with its own rare-metal share,
   * and a size in radius fractions rather than an angle, because a buried
   * body is a lump rather than a patch of ground. */
  function deepBodies(body, sys, tag) {
    if (!body || (body.kind !== 'planet' && body.kind !== 'moon')) return [];
    var gt = tag + 'grav:';
    var n = Math.floor(hash01(gt + 'n') * 3.6);          // 0..3, 0 about 28% of the time
    var R = body.radius || 1;
    var out = [];
    for (var i = 0; i < n; i++) {
      var bt = gt + 'b' + i + ':';
      var c = sphereDir(bt + 'c');
      /* Two in three are drillable; the rest are the ones that hurt. A deep
       * body on a small moon is capped so it stays inside the moon. */
      var hb = hash01(bt + 'band');
      var cover = hb < 0.66 ? spanAt(COVER_MID, hash01(bt + 'dm'))
                            : spanAt(COVER_DEEP, hash01(bt + 'dd'));
      cover = Math.min(cover, 0.30 * R);
      var radKm = 4 + 45 * hash01(bt + 'rad');
      var share = hash01(bt + 'share');
      out.push({ c: c, cover: cover, band: bandOf(cover),
                 radKm: radKm,
                 /* Depth to the body's CENTRE - what the field falls off
                  * with - and the same as a radius fraction, for the slice. */
                 zKm: cover + radKm,
                 d: Math.max(0.05, 1 - (cover + radKm) / R),
                 /* How much denser than the rock around it. Iron runs about
                  * 7.9, the platinum group past 21, so a rare-rich body
                  * pulls harder for its size - which is what makes an
                  * unexplained anomaly worth the trip. */
                 w: 0.35 + 0.65 * hash01(bt + 'w'),
                 share: share * share });
    }
    return out;
  }

  function sphereDir(tag) {
    var z = 2 * hash01(tag + 'z') - 1, a = 2 * Math.PI * hash01(tag + 'a');
    var s = Math.sqrt(Math.max(0, 1 - z * z));
    return [s * Math.cos(a), s * Math.sin(a), z];
  }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function dirOfLatLon(lat, lon) {
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  }
  /* The survey cell a latitude/longitude falls in - the same lat/lon a pad
   * or a landing spot carries (sim.js surfaceOffset, landSpot). */
  function cellOfLatLon(lat, lon) {
    var la = Math.floor((lat + Math.PI / 2) / (Math.PI / LAT_BINS));
    la = Math.max(0, Math.min(LAT_BINS - 1, la));
    var l = lon % (2 * Math.PI); if (l < 0) l += 2 * Math.PI;
    var lo = Math.min(LON_BINS - 1, Math.floor(l / (2 * Math.PI / LON_BINS)));
    return la * LON_BINS + lo;
  }
  /* A world direction at time t, to its cell (the inverse of markAt). */
  function cellOfWorld(body, dirW, t) {
    var fr = spinFrame(body, t);
    var x = dot(dirW, fr.e1), y = dot(dirW, fr.e2), z = dot(dirW, fr.n);
    var c = Math.cos(-fr.turn), s = Math.sin(-fr.turn);
    var bx = x * c - y * s, by = x * s + y * c;
    var r = Math.sqrt(bx * bx + by * by + z * z) || 1;
    return cellOfLatLon(Math.asin(Math.max(-1, Math.min(1, z / r))), Math.atan2(by, bx));
  }
  /* A cell's centre as a body-fixed vector in world axes: the shader's
   * frame (Weather.bodyFixed), so the two agree on where a coastline is. */
  function cellBodyFixed(fr, i) {
    var cc = CELL_CENTRES[i];
    return { x: cc[0] * fr.e1.x + cc[1] * fr.e2.x + cc[2] * fr.n.x,
             y: cc[0] * fr.e1.y + cc[1] * fr.e2.y + cc[2] * fr.n.y,
             z: cc[0] * fr.e1.z + cc[1] * fr.e2.z + cc[2] * fr.n.z };
  }
  /* Seas and ice per cell, as the picture paints them (null: no picture to
   * ask, which is a giant, or a run without weather.js). */
  function terrainCells(body, sys) {
    var W = global.Weather;
    if (!W || !W.terrainAt) return null;
    var T = W.terrainOf(body);
    if (!(T.ocean > 0.001) && !(T.ice > 0.001) && !body.habitableBand) return null;
    var fr = spinFrame(body, 0);
    var sunB = null;
    if (body.habitableBand === 'terminator' && global.Sim && global.Sim.bodyPosition && sys && sys.root) {
      var Sim = global.Sim;
      var sp = Sim.bodyPosition(sys.root, sys, 0), bp = Sim.bodyPosition(body, sys, 0);
      var d = { x: sp.x - bp.x, y: sp.y - bp.y, z: sp.z - bp.z }, dl = len(d) || 1;
      sunB = W.bodyFixed(body, scale(d, 1 / dl), 0);
    }
    var sea = new Float32Array(NCELL), ice = new Float32Array(NCELL);
    for (var i = 0; i < NCELL; i++) {
      var g = W.terrainAt(body, cellBodyFixed(fr, i), sunB);
      sea[i] = g.lava ? 0 : g.sea;
      ice[i] = g.ice;
    }
    return { sea: sea, ice: ice, lava: !!T.lava };
  }
  /* THE SURFACE UNDER THE READOUT (2026-11-22). Astra: the scanner's
   * readout should be superimposable on a map of the surface. One colour
   * per cell, asked of the same arithmetic gl.js paints the planet with
   * (Weather.terrainAt: elevation, seas, ice, biome), so the map's coasts
   * are the coasts you can see from orbit; and a class per cell (0 land,
   * 1 sea, 2 ice, 3 lava) for the outline style and its coastlines. A
   * giant has no surface: its cloud colour in latitude bands. Cached per
   * body; nothing stored. Where it may be SHOWN is the screen's business
   * (only over ground you have flown). */
  var SURF_CACHE = new WeakMap();
  function hexUnit(h) {
    var m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return [0.5, 0.5, 0.5];
    var v = parseInt(m[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }
  function surfaceMap(body, sys) {
    if (!body || (body.kind !== 'planet' && body.kind !== 'moon')) return null;
    var hit = SURF_CACHE.get(body);
    if (hit && hit.sys === sys) return hit;
    var W = global.Weather;
    var rgb = new Uint8Array(NCELL * 3), cls = new Uint8Array(NCELL);
    var fr = spinFrame(body, 0), base = hexUnit(body.color);
    var giant = /giant/i.test(body.type || '');
    if (giant || !W || !W.terrainAt) {
      for (var g = 0; g < NCELL; g++) {
        var cc = CELL_CENTRES[g], lat = Math.asin(Math.max(-1, Math.min(1, cc[2])));
        var band = 0.85 + 0.15 * Math.sin(lat * 9 + hash01(body.id + 'band') * 6);
        rgb[g * 3] = Math.min(255, base[0] * band * 255);
        rgb[g * 3 + 1] = Math.min(255, base[1] * band * 255);
        rgb[g * 3 + 2] = Math.min(255, base[2] * band * 255);
      }
      hit = { sys: sys, rgb: rgb, cls: cls, giant: true };
      SURF_CACHE.set(body, hit);
      return hit;
    }
    var T = W.terrainOf(body), seaC = hexUnit(T.sea), iceC = [0.90, 0.94, 0.97];
    var sunB = null;
    if (body.habitableBand === 'terminator' && global.Sim && global.Sim.bodyPosition && sys && sys.root) {
      var sp = global.Sim.bodyPosition(sys.root, sys, 0), bp = global.Sim.bodyPosition(body, sys, 0);
      var dd = { x: sp.x - bp.x, y: sp.y - bp.y, z: sp.z - bp.z }, dl = len(dd) || 1;
      sunB = W.bodyFixed(body, scale(dd, 1 / dl), 0);
    }
    var EL = W.elevationAt, HS = 0.004;
    for (var i = 0; i < NCELL; i++) {
      var p = cellBodyFixed(fr, i);
      var t = W.terrainAt(body, p, sunB);
      var land = t.bio && t.bio.rgb ? t.bio.rgb : base;
      /* A little relief, as the picture's light gives it. */
      var sh = 0.82 + 0.36 * Math.max(0, Math.min(1, t.elev));
      var r = land[0] * sh, gg = land[1] * sh, b = land[2] * sh;
      var s = t.sea, ic = t.ice;
      /* TEXTURE (2026-11-22, Astra: "the ice caps read as untextured").
       * The planet picture gets its texture from the sun across the
       * relief and from ground-detail mottling; a flat map has neither, so
       * a cap was one flat white. Two terms from the same elevation field:
       *   HILLSHADE, the slope toward a light from the north-west, from
       *     the field a quarter-cell east and north of the centre;
       *   MOTTLE, the same field at six times the frequency - sastrugi and
       *     melt-pond grain on ice, a little grain on rock.
       * Ice also takes a faint blue-grey where the mottle runs low, as the
       * picture's ice does ("bright ground is subtle", gl.js). */
      var hs = 0, mo = 0.47;
      /* Pack ice over a sea is ground to the eye: it gets the texture too
       * (the first cut skipped every sea cell, and a polar cap on an ocean
       * world is nearly all sea underneath - so it stayed flat). */
      var solid = Math.max(1 - s, ic);
      if (EL && solid > 0.02) {
        var ex = -p.y, ey = p.x, el2 = Math.sqrt(ex * ex + ey * ey) || 1;
        ex /= el2; ey /= el2;
        var nx = -p.z * ey, ny = p.z * ex, nz = p.x * ey - p.y * ex;
        var e0 = t.elev;
        var e1 = EL(body, { x: p.x + ex * HS, y: p.y + ey * HS, z: p.z });
        var e2 = EL(body, { x: p.x + nx * HS, y: p.y + ny * HS, z: p.z + nz * HS });
        hs = Math.max(-0.25, Math.min(0.25, 0.12 * ((e2 - e0) - (e1 - e0)) / HS));
        mo = EL(body, { x: p.x * 6, y: p.y * 6, z: p.z * 6 });
      }
      var mf = Math.max(0, Math.min(1, (mo - 0.34) / 0.26));
      var iceT = [iceC[0] - 0.08 * (1 - mf), iceC[1] - 0.05 * (1 - mf), iceC[2] - 0.01 * (1 - mf)];
      r = r + (seaC[0] - r) * s; gg = gg + (seaC[1] - gg) * s; b = b + (seaC[2] - b) * s;
      r = r + (iceT[0] - r) * ic; gg = gg + (iceT[1] - gg) * ic; b = b + (iceT[2] - b) * ic;
      var grain = 1 + (hs + (mo - 0.47) * (0.25 + 0.35 * ic)) * solid;
      r *= grain; gg *= grain; b *= grain;
      rgb[i * 3] = Math.max(0, Math.min(255, r * 255));
      rgb[i * 3 + 1] = Math.max(0, Math.min(255, gg * 255));
      rgb[i * 3 + 2] = Math.max(0, Math.min(255, b * 255));
      cls[i] = ic >= 0.5 ? 2 : s >= 0.5 ? (t.lava ? 3 : 1) : 0;
    }
    hit = { sys: sys, rgb: rgb, cls: cls, giant: false };
    SURF_CACHE.set(body, hit);
    return hit;
  }
  /* A field of bumps, normalised so its best cell is 1, over a floor. */
  function bumps(list, floor) {
    var f = new Float32Array(NCELL), top = 0;
    for (var i = 0; i < NCELL; i++) {
      var cc = CELL_CENTRES[i], v = 0;
      for (var j = 0; j < list.length; j++) {
        var b = list[j];
        var ang = Math.acos(Math.max(-1, Math.min(1, dot3(cc, b.c))));
        v = Math.max(v, b.w * Math.exp(-(ang / b.r) * (ang / b.r)));
      }
      f[i] = v; if (v > top) top = v;
    }
    for (i = 0; i < NCELL; i++) f[i] = floor + (1 - floor) * (top > 0 ? f[i] / top : 0);
    return f;
  }

  function groundMap(body, sys) {
    if (!body || (body.kind !== 'planet' && body.kind !== 'moon')) return null;
    var star = sys.star ? sys.star.id : (sys.root && sys.root.id) || '';
    var tag = (sys.seedTag || sys.name || star) + '|' + body.id + '|';
    /* Cached on the body object itself, not by tag: body ids repeat from
     * system to system, and so, now and then, do star names. */
    var hit = GROUND_CACHE.get(body);
    if (hit && hit.sys === sys) return hit;
    var rows = bodyDeposits(body, sys), g = {};
    rows.forEach(function (r) { g[r.cid] = r.grade; });
    var key = typeKey(body);
    var terr = terrainCells(body, sys);
    var out = { tag: tag, sys: sys, world: g, grade: {}, sea: terr ? terr.sea : null, ice: terr ? terr.ice : null };

    /* METAL PROVINCES. Province 0 is the strongest. Each surface mining
     * port stands on one - on the middle of its cell, so the ground it
     * stands on is the province's best - and a port that sells rare metals
     * stands on a rich mix. Each carries its own rare-metal share. */
    var heads = portsOn(body, sys).filter(function (p) {
      return p.surface && roleOf(p) === 'mining' && typeof p.lat === 'number';
    }).map(function (p) {
      var rows2 = (p.market && p.market.rows) || {}, best = 'ores', bp = -1;
      ['ores', 'rare', 'fissile'].forEach(function (cid) {
        var prod = rows2[cid] ? (rows2[cid].prod || 0) : 0;
        if (prod > bp) { bp = prod; best = cid; }
      });
      var cc0 = CELL_CENTRES[cellOfLatLon(p.lat, p.lon)];
      return { c: [cc0[0], cc0[1], cc0[2]], cid: best };
    });
    var metalHeads = heads.filter(function (h) { return h.cid !== 'fissile'; });
    var nProv = Math.max(metalHeads.length + 1, 2 + Math.floor(hash01(tag + 'prov#') * 4));
    /* ORE STANDS ON DRY LAND WHERE THERE IS ANY (fixed 2026-11-03). Two ways
     * a world with land used to end up with its best ore offshore or under
     * a cap, both found when stars stage 2 made wet worlds common (282 of
     * 286 land worlds passed ground.test; the four were all one of these):
     *   - A mostly-ocean world, 5-22 dry cells of 288: twelve random tries
     *     at a dry spot all fall in the sea about as often as not, and the
     *     fallback was one more random spot, wet. Now the fallback is the
     *     dry cell nearest that spot — still seed data, still no draws, and
     *     only the provinces that used to miss move.
     *   - Every mine standing on ice or at a sea platform: the province is
     *     the mine (that is right, a mine is where the ore is), but then no
     *     province on land was at full strength. Now the first province
     *     that is not a mine's is, in that case only. */
    var dryCell = function (i) { return terr.sea[i] < 0.5 && terr.ice[i] < 0.5; };
    var landCells = [];
    if (terr && !terr.lava) for (var lc = 0; lc < NCELL; lc++) if (dryCell(lc)) landCells.push(lc);
    var headOnLand = !terr || terr.lava || metalHeads.some(function (h) {
      return dryCell(cellOfLatLon(Math.asin(h.c[2]), Math.atan2(h.c[1], h.c[0])));
    });
    var prov = [];
    for (var j = 0; j < nProv; j++) {
      var pt = tag + 'prov' + j + ':', c = null;
      if (j < metalHeads.length) c = metalHeads[j].c;
      for (var tries = 0; !c && tries < 12; tries++) {
        var cand = sphereDir(pt + tries);
        if (!terr || terr.lava) { c = cand; break; }
        var ci = cellOfLatLon(Math.asin(cand[2]), Math.atan2(cand[1], cand[0]));
        if (terr.sea[ci] < 0.5 && terr.ice[ci] < 0.5) c = cand;
      }
      if (!c) {
        c = sphereDir(pt + 'last');
        if (landCells.length) {
          var bestDot = -2, bestC = null;
          for (var lk = 0; lk < landCells.length; lk++) {
            var lcc = CELL_CENTRES[landCells[lk]], dd = dot3(lcc, c);
            if (dd > bestDot) { bestDot = dd; bestC = lcc; }
          }
          c = [bestC[0], bestC[1], bestC[2]];
        }
      }
      var share = hash01(pt + 'share');
      share = share * share;
      var isHead = j < metalHeads.length;
      if (isHead && metalHeads[j].cid === 'rare') share = Math.max(share, 0.8);
      var fullDry = !headOnLand && j === metalHeads.length && landCells.length > 0;
      prov.push({ c: c, r: 0.16 + 0.38 * hash01(pt + 'r'),
                  w: (j === 0 || isHead || fullDry) ? 1 : 0.45 + 0.5 * hash01(pt + 'w'),
                  share: share,
                  /* Shallow by construction: it shows on the surface map, so
                   * it outcrops. A mine's own province is shallowest of all -
                   * somebody is standing on it. */
                  cover: isHead ? COVER_SHALLOW[0]
                                : spanAt(COVER_SHALLOW, hash01(pt + 'depth')) });
    }
    if (g.ores) {
      var of = bumps(prov, ORE_FLOOR);
      out.grade.ores = scaleBy(of, g.ores, terr, 0.75);
    }
    if (g.rare) {
      var rf = bumps(prov.map(function (p) { return { c: p.c, r: p.r * 0.8, w: p.w * (0.15 + 0.85 * p.share) }; }),
                     RARE_FLOOR);
      out.grade.rare = scaleBy(rf, g.rare, terr, 0.75);
    }
    var RK = body.radius || 1;
    out.provinces = prov.map(function (p) {
      /* AN ORE PROVINCE IS NOT A BALL OF METAL. The patch can be continental
       * - 0.16 to 0.54 radians is 1,500 to 5,200 km on a big world - but the
       * ore in it is dispersed through a few kilometres of crust, not welded
       * into a sphere the width of the patch. Sizing the lump off the patch
       * put "1,157 km across" on the readout and made every province
       * outshout the buried bodies the instrument exists to find. So: an
       * ore-body scale, a little larger in a larger province, capped. */
      var radKm = Math.max(2, Math.min(25, 4 + p.r * 30));
      return { lat: Math.asin(p.c[2]), lon: Math.atan2(p.c[1], p.c[0]),
               r: p.r, share: p.share, c: [p.c[0], p.c[1], p.c[2]], w: p.w,
               cover: p.cover, radKm: radKm, zKm: p.cover + radKm,
               d: Math.max(0.05, 1 - (p.cover + radKm) / RK),
               band: bandOf(p.cover), reach: BAND_REACH[bandOf(p.cover)] };
    });
    /* Buried mass the surface map knows nothing about. Read by gravity.js;
     * out.grade is deliberately untouched by it. */
    out.deep = deepBodies(body, sys, tag).map(function (b) {
      return { lat: Math.asin(b.c[2]), lon: Math.atan2(b.c[1], b.c[0]),
               c: b.c, d: b.d, band: b.band, reach: BAND_REACH[b.band],
               cover: b.cover, radKm: b.radKm, zKm: b.zKm,
               w: b.w, share: b.share };
    });
    /* FISSILE HOTSPOTS. */
    if (g.fissile) {
      var fisHeads = heads.filter(function (h) { return h.cid === 'fissile'; });
      var nHot = Math.max(fisHeads.length, 1 + Math.floor(hash01(tag + 'hot#') * 3)), hots = [];
      for (var k = 0; k < nHot; k++) {
        hots.push({ c: k < fisHeads.length ? fisHeads[k].c : sphereDir(tag + 'hot' + k + ':'),
                    r: 0.08 + 0.14 * hash01(tag + 'hot' + k + ':r'),
                    w: (k === 0 || k < fisHeads.length) ? 1 : 0.4 + 0.6 * hash01(tag + 'hot' + k + ':w') });
      }
      out.grade.fissile = scaleBy(bumps(hots, FISSILE_FLOOR), g.fissile, terr, 0.5);
      var RH = body.radius || 1;
      out.hotspots = hots.map(function (h, hi) {
        var hc = hi < fisHeads.length ? COVER_SHALLOW[0]
                                      : spanAt(COVER_SHALLOW, hash01(tag + 'hot' + hi + ':depth'));
        var hr = Math.max(1.5, Math.min(12, 2 + h.r * 25));
        return { lat: Math.asin(h.c[2]), lon: Math.atan2(h.c[1], h.c[0]),
                 c: [h.c[0], h.c[1], h.c[2]], r: h.r, w: h.w,
                 cover: hc, radKm: hr, zKm: hc + hr,
                 d: Math.max(0.05, 1 - (hc + hr) / RH),
                 band: bandOf(hc), reach: BAND_REACH[bandOf(hc)] };
      });
    }
    /* WATER, where the picture has it. */
    if (g.water) {
      var wf = new Float32Array(NCELL), icy = key === 'iceball' || key === 'iceMoon';
      var damp = icy ? 0.6 : DAMP_FLOOR, any = 0;
      for (var i = 0; i < NCELL; i++) {
        var v = damp;
        if (terr) v = Math.max(v, terr.sea[i], terr.ice[i]);
        wf[i] = v; if (v > any) any = v;
      }
      /* No sea and no cap to be seen (a dry rock, a moon the shader does
       * not dress): the ice is buried, poleward, in patches. */
      if (!terr || any <= damp + 1e-6) {
        var buried = [];
        for (var q = 0; q < 3; q++) {
          var dq = sphereDir(tag + 'ice' + q + ':');
          var pole = hash01(tag + 'ice' + q + ':p') < 0.5 ? -1 : 1;
          dq[2] = pole * (0.6 + 0.4 * Math.abs(dq[2]));
          var dl3 = Math.sqrt(dot3(dq, dq)); dq = [dq[0] / dl3, dq[1] / dl3, dq[2] / dl3];
          buried.push({ c: dq, r: 0.25 + 0.3 * hash01(tag + 'ice' + q + ':r'), w: q === 0 ? 1 : 0.6 });
        }
        var bf = bumps(buried, damp);
        for (i = 0; i < NCELL; i++) wf[i] = Math.max(wf[i], bf[i]);
        /* Kept for interior.js (2026-11-22), which gives each patch a depth
         * and a size: the buried ice is a mass too, a lighter one. Additive -
         * nothing here reads it. */
        out.buriedIce = buried.map(function (b) { return { c: [b.c[0], b.c[1], b.c[2]], r: b.r, w: b.w }; });
      }
      var wTop = 0;
      for (i = 0; i < NCELL; i++) if (wf[i] > wTop) wTop = wf[i];
      out.grade.water = new Float32Array(NCELL);
      for (i = 0; i < NCELL; i++) out.grade.water[i] = g.water * (wTop > 0 ? wf[i] / wTop : 0);
    }
    if (g.hydrogen) {
      out.grade.hydrogen = new Float32Array(NCELL);
      for (i = 0; i < NCELL; i++) out.grade.hydrogen[i] = g.hydrogen;
    }
    GROUND_CACHE.set(body, out);
    return out;
  }
  /* World grade times the local field. Under a sea the ore is still there
   * but harder to reach: `wet` of it is lost where the cell is drowned. */
  function scaleBy(f, grade, terr, wet) {
    var o = new Float32Array(NCELL);
    for (var i = 0; i < NCELL; i++) {
      var k = terr ? 1 - wet * terr.sea[i] : 1;
      o[i] = grade * f[i] * k;
    }
    return o;
  }
  /* The local grade of one commodity in one cell (0 where there is none). */
  function localGrade(body, sys, cid, cell) {
    var m = groundMap(body, sys);
    var a = m && m.grade[cid];
    return a ? a[cell] : 0;
  }
  /* Everything in one cell, richest first by value. */
  function groundAt(body, sys, cell) {
    var m = groundMap(body, sys);
    if (!m) return [];
    var Eco = global.Economy;
    return CIDS.filter(function (cid) { return m.grade[cid] && m.grade[cid][cell] > 0.005; }).map(function (cid) {
      var gr = m.grade[cid][cell];
      var base = Eco && Eco.BY_ID && Eco.BY_ID[cid] ? Eco.BY_ID[cid].base : 1;
      return { cid: cid, name: NAMES[cid], grade: gr, worth: gr * base };
    }).sort(function (a, b) { return b.worth - a.worth; });
  }
  /* Has the survey read this commodity on this cell? Its class's own
   * coverage, cell by cell. */
  function cellRead(rec, cid, cell) {
    if (!rec) return false;
    var cls = classOf(cid);
    var field = cls >= 3 ? 'cells2' : cls === 2 ? 'cellsF' : 'cells';
    var a = cellsOf(rec, field);
    return !!a[cell];
  }

  function remaining(G, key, rows) {
    var ex = (G && G.extracted && G.extracted[key]) || {};
    return rows.map(function (r) {
      var left = isFinite(r.tonnes) ? Math.max(0, r.tonnes - (ex[r.cid] || 0)) : r.tonnes;
      return { cid: r.cid, name: r.name, grade: r.grade, tonnes: left,
               depleted: isFinite(r.tonnes) && r.tonnes > 0 ? 1 - left / r.tonnes : 0 };
    });
  }

  /* ---- coverage -------------------------------------------------------- */
  /* ONE-DEGREE CELLS (2026-11-10, Astra: "raise the grid to 1 degree
   * cells"). It was 12 x 24 (15 degrees), too coarse to say WHERE on a map a
   * deposit is. Records saved on the old grid are 72 hex digits; cellsOf
   * reads them by upsampling, so no career loses ground and the save
   * version does not move. */
  var LAT_BINS = 180, LON_BINS = 360, NCELL = LAT_BINS * LON_BINS;
  var OLD_LAT = 12, OLD_LON = 24;
  var CELL_PAD = 0.3 * Math.PI / LAT_BINS;   // rad, a third of a cell - see markAt
  var ROW_SIN = [], ROW_COS = [];
  for (var rw = 0; rw < LAT_BINS; rw++) {
    var rlat = -Math.PI / 2 + (rw + 0.5) * Math.PI / LAT_BINS;
    ROW_SIN[rw] = Math.sin(rlat); ROW_COS[rw] = Math.cos(rlat);
  }
  var LAT_W = [];
  (function () {
    var tot = 0;
    for (var i = 0; i < LAT_BINS; i++) {
      var a = -Math.PI / 2 + i * Math.PI / LAT_BINS, b = a + Math.PI / LAT_BINS;
      LAT_W[i] = (Math.sin(b) - Math.sin(a)) / LON_BINS;
      tot += LAT_W[i] * LON_BINS;
    }
    for (i = 0; i < LAT_BINS; i++) LAT_W[i] /= tot;
  })();
  var CELL_CENTRES = [];
  for (var li = 0; li < LAT_BINS; li++) {
    for (var lo = 0; lo < LON_BINS; lo++) {
      var la = -Math.PI / 2 + (li + 0.5) * Math.PI / LAT_BINS, ln = (lo + 0.5) * 2 * Math.PI / LON_BINS;
      CELL_CENTRES.push([Math.cos(la) * Math.cos(ln), Math.cos(la) * Math.sin(ln), Math.sin(la)]);
    }
  }

  /* `field` is 'cells' (everything mapped, by either instrument) or
   * 'cells2' (what the deep array itself mapped). Each has its own
   * unpacked cache beside it. */
  function cellsOf(rec, field) {
    field = field || 'cells';
    var cache = '_' + field;
    if (!rec[cache]) {
      var a = new Uint8Array(NCELL), s = rec[field] || '';
      if (s.length && s.length <= OLD_LAT * OLD_LON / 4) {
        /* A record from the 15-degree grid: each old cell becomes the
         * block of one-degree cells it covered. */
        var ratLat = LAT_BINS / OLD_LAT, ratLon = LON_BINS / OLD_LON;
        for (var la0 = 0; la0 < LAT_BINS; la0++) {
          for (var lo0 = 0; lo0 < LON_BINS; lo0++) {
            var oi = Math.floor(la0 / ratLat) * OLD_LON + Math.floor(lo0 / ratLon);
            var onib = parseInt(s.charAt(oi >> 2) || '0', 16);
            a[la0 * LON_BINS + lo0] = (onib >> (oi & 3)) & 1;
          }
        }
      } else {
        for (var i = 0; i < NCELL; i++) {
          var nib = parseInt(s.charAt(i >> 2) || '0', 16);
          a[i] = (nib >> (i & 3)) & 1;
        }
      }
      rec[cache] = a;
    }
    return rec[cache];
  }

  /* SCANNER AUDIT, 2026-10-17. Two things a record now keeps that it did
   * not, both because the old single numbers could be gamed:
   *   cov2  - the share mapped WITH THE DEEP ARRAY. `grade` used to be the
   *           best instrument ever used, so a world mapped 99% with the
   *           scanner and one cell with the array sold, and showed
   *           tonnages, as if the array had mapped all of it.
   *   tMean - the coverage-weighted date of the mapping. Value used to age
   *           off `t`, the last time any ground was gained, so one fresh
   *           cell made a year-old survey sell as new. `t` stays, for the
   *           page's "as of".
   * An older record has neither: its array share is all or nothing by its
   * grade, and its date is `t`, exactly what it was worth before. */
  function arrayCov(rec) {
    if (typeof rec.cov2 === 'number') return rec.cov2;
    return (rec.grade || 0) >= 2 ? (rec.cov || 0) : 0;
  }
  function meanT(rec) {
    return typeof rec.tMean === 'number' ? rec.tMean : rec.t;
  }
  /* Bring a record from before the split up to date, once: an array-grade
   * record counts everything it had as array-mapped, anything else as
   * scanner-mapped. Worth exactly what it was before. */
  /* Version 2 (2026-10-21) is the three-grade survey. Before it, grade 2
   * WAS the deep array, and the array read every class - so an old array
   * record becomes grade 3 with its fissile coverage equal to its array
   * coverage, worth exactly what it was. An old scanner record reads the
   * common class only, because that is what the scanner reads now. */
  function migrateRec(rec) {
    if (!rec || rec.v >= 2) return;
    var arr = (rec.grade || 0) >= 2;
    if (typeof rec.cov2 !== 'number') {
      rec.cells2 = arr ? (rec.cells || '') : '';
      if (rec.fields) rec.fields2 = arr ? Object.assign({}, rec.fields) : {};
      rec.cov2 = arr ? (rec.cov || 0) : 0;
      if (rec.soldCov2 === undefined) rec.soldCov2 = arr ? (rec.soldCov || 0) : 0;
    }
    rec.cellsF = rec.cells2 || '';
    if (rec.fields2) rec.fieldsF = Object.assign({}, rec.fields2);
    rec.covF = rec.cov2 || 0;
    rec.soldCovF = rec.soldCov2 || 0;
    if (arr) rec.grade = TOP;
    rec.v = 2;
    delete rec._cells2; delete rec._cellsF;
  }
  /* Coverage, and coverage already sold, of one class. A record from
   * before version 2 answers by the old rule: only the array read
   * fissiles. */
  function covClass(rec, cls) {
    if (!rec) return 0;
    if (cls >= 3) return arrayCov(rec);
    if (cls === 2) return typeof rec.covF === 'number' ? rec.covF : arrayCov(rec);
    return rec.cov || 0;
  }
  function soldClass(rec, cls) {
    if (!rec) return 0;
    if (cls >= 3) return soldArray(rec);
    if (cls === 2) return typeof rec.soldCovF === 'number' ? rec.soldCovF : soldArray(rec);
    return rec.soldCov || 0;
  }
  /* Has this survey read this commodity well enough to say anything? The
   * same tenth-of-the-ground floor the SURVEY page has always used. */
  function readable(rec, cid) { return covClass(rec, classOf(cid)) >= 0.1; }
  function unsoldAny(rec) {
    var u = 0;
    for (var c = 1; c <= TOP; c++) u = Math.max(u, covClass(rec, c) - soldClass(rec, c));
    return u;
  }
  /* Fold `gained` coverage taken at time t into the record's mean date. */
  function ageIn(rec, before, after, t) {
    var add = Math.max(0, after - before);
    if (!add) return;
    var prev = meanT(rec);
    rec.tMean = (prev === null || prev === undefined || before <= 0) ? t
              : (prev * before + t * add) / after;
  }
  function packCells(a) {
    var s = '';
    for (var i = 0; i < NCELL; i += 4) {
      s += ((a[i] | (a[i + 1] << 1) | (a[i + 2] << 2) | (a[i + 3] << 3)) & 15).toString(16);
    }
    return s;
  }
  function coverageOf(a) {
    var c = 0;
    for (var i = 0; i < NCELL; i++) if (a[i]) c += LAT_W[(i / LON_BINS) | 0];
    return Math.min(1, c);
  }
  /* The equatorial band a ring lies in: the cells within 15 degrees. */
  function bandCoverage(a) {
    var c = 0, t = 0;
    for (var i = 0; i < NCELL; i++) {
      var lat = (i / LON_BINS) | 0, band = LAT_BINS / 12;   // within 15 degrees of the equator
      if (lat < LAT_BINS / 2 - band || lat > LAT_BINS / 2 + band - 1) continue;
      t++; if (a[i]) c++;
    }
    return t ? c / t : 0;
  }

  /* The world's spin frame: n its axis (Rings.ringFrame is the one
   * derivation of it), e1/e2 the equator, and how far it has turned. */
  function spinFrame(body, t) {
    var Rg = global.Rings;
    var f = Rg && Rg.ringFrame ? Rg.ringFrame(body)
          : { e1: { x: 1, y: 0, z: 0 }, e2: { x: 0, y: 1, z: 0 }, n: { x: 0, y: 0, z: 1 } };
    var rot = body.rotation, turn = 0;
    if (rot && rot.period) turn = (rot.phase || 0) + 2 * Math.PI * t / rot.period;
    return { e1: f.e1, e2: f.e2, n: f.n, turn: turn };
  }

  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function scale(a, k) { return { x: a.x * k, y: a.y * k, z: a.z * k }; }
  function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  /* Rodrigues: v turned by angle th about unit axis k. */
  function rotate(v, k, th) {
    var c = Math.cos(th), s = Math.sin(th);
    return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
  }

  /* ---- THE POWER BOOST (2027-01-01) --------------------------------------
   * The owner's decision of 2026-12-31 and 2027-01-01: spare reactor power
   * sent to the survey instruments improves the survey's yield, by a chance
   * proportional to the extra power, and the yield she chose is FASTER
   * COVERAGE - a boosted survey maps a world in fewer orbits. Nothing about
   * the ground changes: deposits and grades are the world's, and a boosted
   * map reads what an unboosted one reads. (Deeper readings from a cheap
   * scanner were the other candidate, and were declined: they would
   * undercut the instruments that exist to give them.)
   * Design note: docs/superpowers/specs/2027-01-01-survey-power-boost-design.md.
   *
   * THE RULE. Boosted, the instrument also reads a thin OUTER BAND: from
   * the edge of its swath outward as far again as the swath is wide, and
   * never past the horizon (boostReach). Every cell of a world carries one
   * fixed number in [0, 1), and a cell in the band resolves when its number
   * is under the chance p. The band holds about as many cells as the swath,
   * so a pass resolves about p extra cells for each one it sweeps.
   *
   * NOT A DICE ROLL (doctrine 1). The number is a hash of the world, the
   * instrument family and the cell - the "same hash, moved threshold" rule
   * this file opens with. Power only moves the threshold, so more power
   * resolves a superset of what less would; the same world flown the same
   * way gives the same map; and since what resolves depends only on which
   * ground the band passed over, never on when or in what order, a warped
   * frame walking its arc backwards leaves what flying it forwards leaves.
   * A cell whose number is over p is not resolved by the band however often
   * it passes: that ground needs a real pass.
   *
   * WHY A BAND AND NOT "A NEIGHBOURING CELL", which is how it was first put
   * to her. That was built first and measured (doctrine 6), and it does
   * nothing: a swath is 9 to 34 cells either side of the track, every
   * interior cell's neighbours are swept anyway, and only the outermost
   * ring can add ground. With one adjoining cell per swept cell and a
   * chance of 1, orbits to 90% did not move in the first decimal on any of
   * four worlds; with that one cell thrown anywhere within 12 degrees, 3.6
   * orbits became 3.5. The band is the same yield - p cells beside the
   * swath for each cell in it - with the number held by the cell resolved
   * instead of the cell next to it. The builder's call, recorded as such in
   * the design note with what it costs if wrong.
   *
   * ONE TABLE PER INSTRUMENT FAMILY, NOT PER GRADE. The three ore arrays
   * (cells, cellsF, cells2) share one, because the game leans on each being
   * inside the one below: claims.js and outposts.js ask only whether ground
   * is in `cells`. A table per grade would resolve a cell's tonnage on
   * ground the claims office calls unmapped. The magnetometer has its own
   * and the sounder has its own; the sounder's season array and its union
   * share one, so the union stays a union.
   *
   * NOT THE GRAVIMETER: gravity.js keeps no coverage at all (its slices and
   * contacts are pure functions of the world and the tier), so there is
   * nothing to speed up. Nor belts, which are mapped field by field. A ring
   * takes its planet's equatorial band and so follows without code.
   *
   * K AND CAP, MEASURED 2027-01-01 (tools/measure-surveyboost.cjs; the full
   * table is in the design note). A survey scanner on polar and inclined
   * orbits at 1.05, 1.3 and 2 radii over six worlds of three galaxies, 24
   * flights that reach 90% coverage; orbits to 90% at a stated chance, as a
   * share of the unboosted figure:
   *     chance   mean   least saved   most saved
   *     0.25     0.93   0.98          0.86
   *     0.5      0.83   0.94          0.59
   *     0.6      0.78   0.93          0.54
   *     0.7      0.73   0.90          0.51
   *     0.75     0.71   0.89          0.50
   *     0.8      0.68   0.89          0.47
   *     1        0.57   0.86          0.24
   * The target was a clear gain at ALL on a well-powered survey ship -
   * roughly a quarter to a half fewer orbits - and never more than halving
   * the time. So THE CAP IS 0.7: 27% fewer orbits on average, and the
   * largest chance at which no flight in the sample was more than halved
   * (0.75 halves one exactly; uncapped, a high orbit maps a world in a
   * quarter of the time, which is the instrument being replaced, not
   * helped). And K IS 0.7 TOO, which makes the rule sayable: a megawatt
   * sent for every megawatt the instruments draw is the whole of it, and
   * less is less in proportion. Real fits at ALL: a Sump, a Mule or a
   * Cutter with the deep array all reach the cap (27% fewer orbits); the
   * Guild's shielded array on a Sump 22%, its band being narrower; a Talon
   * with the deep array has 1.2 MW to spare over 6 and gets 3%.
   *
   * "NEVER MORE THAN HALVING" DID NOT SURVIVE A WIDER SAMPLE (2027-01-01,
   * after review; the tool's --wide). The 24 flights above were the whole
   * of the evidence and their margin was 0.01. Three more galaxies at the
   * same orbits, and these six worlds at 1.1, 1.2, 1.5 and 3 radii and at
   * 45 and 75 degrees - 96 flights that reach 90%:
   *     chance   mean   most saved   more than halved
   *     0.5      0.80   0.53          0 of 96
   *     0.6      0.75   0.41          2 of 96
   *     0.7      0.67   0.28         10 of 96
   * The ten at 0.7 are eight at 3 radii, the edge of a scanner's reach
   * (worst 3.9 orbits to 1.1), one over a world with a 9.9-hour day at the
   * usual 1.3 radii (5.5 to 2.1) and one low pass over a 16.5-hour day
   * (12.1 to 5.1). Orbits-to-90% is not a smooth figure: where the plain
   * swaths of successive passes overlap badly, the band fills what they
   * leave and the count drops by more than the band's share of the ground.
   * So no cap on the chance alone makes it a bound, and the two halves of
   * the target pull apart: 0.5 more than halves nothing measured and saves
   * a fifth on average; 0.7 saves a quarter to a third and more than
   * halves one flight in ten. THE CAP STAYS 0.7 here, because the clear
   * gain was the point of the feature, and the claim made to players is
   * now the measured one. Which half gives way is the owner's to say; it
   * is put to her in the design note, and it is this one number.
   *
   * WHAT THE RATIO DOES TO THE CHEAP SCANNER, said plainly because it runs
   * backwards to price: 0.8 MW of instrument on almost any hull has ten
   * times its own draw to spare, so it sits on the cap at HALF. The cap is
   * what keeps that from being silly; whether it is right is in the design
   * note for the owner. */
  var BOOST_K = 0.7, BOOST_CAP = 0.7;
  function boostChance(extraMW, instMW) {
    if (!(extraMW > 0) || !(instMW > 0)) return 0;
    return Math.min(BOOST_CAP, BOOST_K * extraMW / instMW);
  }
  /* How far out the band reaches, as an angle from the point under the
   * ship: twice the swath, but not past the horizon - no amount of power
   * reads ground the world itself is in the way of. A plain swath is half
   * the angle to the horizon (swathAt), so for most instruments the two
   * limits are the same line; the Guild's array and the best sounder
   * already read wider, and have less left to gain. */
  function boostReach(w, R, rad) {
    var horizon = Math.acos(Math.max(-1, Math.min(1, R / Math.max(rad, R * 1.0001))));
    return Math.max(w, Math.min(2 * w, horizon));
  }
  /* A full avalanche of one 32-bit word (murmur3's finaliser). */
  function mix32(h) {
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }
  /* The numbers for one world and one instrument family, 64,800 of them,
   * built once and kept: a string hash per cell per cap would be tens of
   * thousands a frame, and a warped frame walks up to 4,000 caps. The tag
   * is hashed as a string once (hash01, as everything else here is); each
   * cell then mixes its own index into that, in integers, which is still a
   * pure function of (star, body, family, cell) and the same on every
   * machine. A third of a millisecond to build; a few are kept, oldest out
   * first.
   *
   * WHAT THE BAND COSTS A FRAME (CLAUDE.md: anything added to the per-frame
   * path is costed). A boosted cap walks up to four times the cells of a
   * plain one. Measured 2027-01-01 on the cloud workspace, one markAt over
   * untouched ground: 0.013 ms plain and 0.070 ms boosted at the usual
   * 1.3 radii; 0.030 and 0.19 ms at the widest swath there is. At the held
   * 500x a frame is about two caps an array, so a scanner and a coil at
   * 1.3 radii add about 0.2 ms, and the worst case - five arrays, widest
   * swath, all of it fresh ground - about 2 ms. Ground already set is
   * skipped before anything is asked of it, so the usual frame is well
   * under that. Not measured on the Crawler. */
  var BOOST_TABS = new Map(), BOOST_KEEP = 8;
  function boostTable(tag) {
    var hit = BOOST_TABS.get(tag);
    if (hit) return hit;
    var seed = Math.floor(hash01(tag) * 4294967296) >>> 0;
    var u = new Float32Array(NCELL);
    for (var i = 0; i < NCELL; i++) u[i] = mix32(seed ^ Math.imul(i + 1, 0x9e3779b1)) / 4294967296;
    if (BOOST_TABS.size >= BOOST_KEEP) BOOST_TABS.delete(BOOST_TABS.keys().next().value);
    hit = { u: u, tag: tag };
    BOOST_TABS.set(tag, hit);
    return hit;
  }
  /* The world's tag, by the convention bodyDeposits and groundMap use: the
   * system's seed tag first, because body ids repeat between systems and
   * star names now and then do. `family` is 'ore', 'mag' or 'met'. */
  function boostTag(sys, body, family) {
    var star = sys.star ? sys.star.id : (sys.root && sys.root.id) || '';
    return (sys.seedTag || sys.name || star) + '|' + body.id + '|boost:' + family;
  }
  /* What the ship is sending, as a chance. A Combat with no boost in it -
   * the suites' stand-ins, and any build before this - reads as none. */
  function boostOf(ship) {
    var C = global.Combat;
    if (!C || !C.surveyBoost || !ship) return 0;
    var b = C.surveyBoost(ship);
    return b ? boostChance(b.sent, b.inst) : 0;
  }
  /* THE WORDS FOR THE PAGE (doctrine 5): the spare megawatts, the megawatts
   * sent, the chance as a percentage - and, when it cannot boost, why. One
   * answer for every page that shows the control.
   *   text   the button's label: short, because the scanner's bottom row
   *          has 276 px for it in the window the game opens in
   *   line   the same in full, for the message line when it is pressed
   *   why    '' while it is boosting or simply set to OFF; else the reason */
  var BOOST_NAMES = ['OFF', 'HALF', 'ALL'];
  function boostWords(ship) {
    var C = global.Combat;
    if (!C || !C.surveyBoost || !ship) return { text: '', line: '', why: '', level: 0, p: 0 };
    var b = C.surveyBoost(ship), p = boostChance(b.sent, b.inst);
    /* With the switch off, the chance it WOULD be is the useful figure. */
    var pw = b.sent > 0 ? p : boostChance(b.would, b.inst);
    var name = BOOST_NAMES[b.level] || 'OFF', pct = Math.round(p * 100) + '%';
    var text = b.block ? 'BOOST  ·  ' + b.block
             : !b.level ? 'BOOST OFF  ·  ' + b.spare.toFixed(1) + ' MW spare  ·  Shift+B'
             : b.sent > 0 ? 'BOOST ' + name + ' · ' + b.sent.toFixed(1) + ' MW sent of ' + b.spare.toFixed(1) + ' spare · ' + pct
             : 'BOOST ' + name + '  ·  survey off, ' + b.spare.toFixed(1) + ' MW spare';
    return {
      level: b.level, p: p, text: text,
      line: b.spare.toFixed(1) + ' MW spare, ' + b.sent.toFixed(1) + ' MW sent' +
            (b.sent > 0 ? ', ' + pct + ' chance for each cell beside the swath'
                        : b.level && pw > 0 ? ', would be ' + Math.round(pw * 100) + '%' : ''),
      why: b.why || ''
    };
  }

  /* Mark the swath around one sub-ship direction (unit, world frame).
   *
   * `boost` (2027-01-01, above), when given, is { p, tab, wOut }: the
   * chance, the world's table (boostTable), and the band's outer edge
   * (boostReach; twice the swath when not stated). Without it this is what
   * it was before the boost existed, cell for cell - the suite pins that
   * (surveyboost.test.js) - and a set cell is still skipped before anything
   * is asked of it, boosted or not, because set is set. */
  function markAt(cells, fr, dirW, tAt, rotPeriod, w, boost) {
    var turn = fr.turn;
    if (rotPeriod) turn += 2 * Math.PI * (tAt - fr.t) / rotPeriod;
    var x = dot(dirW, fr.e1), y = dot(dirW, fr.e2), z = dot(dirW, fr.n);
    /* Into the body's own frame: undo the turn about the axis. */
    var c = Math.cos(-turn), s = Math.sin(-turn);
    var bx = x * c - y * s, by = x * s + y * c;
    /* A cell counts once the swath reaches into it, not only once it
     * covers the cell's centre: CELL_PAD is about a third of a cell's
     * width. Without it a low orbit's narrow swath (~9 degrees at 1.05 R)
     * could run diagonally between centres 15 degrees apart and leave a
     * chequerboard of holes it had plainly flown over. */
    var cw = Math.cos(w + CELL_PAD), any = 0;
    var bp = boost && boost.p > 0 && boost.tab ? boost.p : 0, bu = bp ? boost.tab.u : null;
    /* Row by row: only the rows the cap reaches, and in each only the
     * columns it can reach. At a degree a cell the whole-grid scan this
     * used to be would be 225 times dearer; the test on each cell it does
     * visit is still the exact one, so the cap is the same cap. */
    var rad = w + CELL_PAD, rowH = Math.PI / LAT_BINS, colW = 2 * Math.PI / LON_BINS;
    /* Boosted, the rows and columns walked are the outer band's, and cwR
     * is its edge. Unboosted cwR IS cw, and nothing below has changed. */
    var cwR = cw;
    if (bp) {
      rad = Math.min(Math.PI, Math.max(w, boost.wOut > 0 ? boost.wOut : 2 * w) + CELL_PAD);
      cwR = Math.cos(rad);
    }
    var sinS = Math.max(-1, Math.min(1, z)), latS = Math.asin(sinS);
    var cosS = Math.sqrt(Math.max(0, 1 - sinS * sinS)), lonS = Math.atan2(by, bx);
    var r0 = Math.max(0, Math.floor((latS - rad + Math.PI / 2) / rowH));
    var r1 = Math.min(LAT_BINS - 1, Math.floor((latS + rad + Math.PI / 2) / rowH));
    for (var la = r0; la <= r1; la++) {
      var sinC = ROW_SIN[la], cosC = ROW_COS[la], full = false, half = 0;
      if (cosS < 1e-6 || cosC < 1e-6) {
        if (sinC * sinS < cwR) continue;
        full = true;
      } else {
        var q = (cwR - sinC * sinS) / (cosC * cosS);
        if (q > 1) continue;
        if (q <= -1) full = true; else half = Math.acos(q) / colW + 1.5;
      }
      var c0 = Math.floor((((lonS % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / colW);
      var nCol = full ? LON_BINS : Math.min(LON_BINS, Math.ceil(2 * half) + 1);
      var start = full ? 0 : c0 - Math.ceil(half);
      for (var k = 0; k < nCol; k++) {
        var lo = ((start + k) % LON_BINS + LON_BINS) % LON_BINS, i = la * LON_BINS + lo;
        if (cells[i]) continue;
        var cc = CELL_CENTRES[i], dc = cc[0] * bx + cc[1] * by + cc[2] * z;
        /* In the swath; or, boosted, in the band with a number under p. */
        if (dc >= cw || (bp && dc >= cwR && bu[i] < bp)) { cells[i] = 1; any++; }
      }
    }
    return any;
  }

  function magLevel(ship) {
    var C = global.Combat;
    return C && C.magLevel ? C.magLevel(ship) : 0;
  }

  /* ---- THE WEATHER SOUNDER (2026-11-22, met data slice 2) ----------------
   * Astra wants the climate "saleable to the planners of prospective
   * stations", gathered by "a sounder plus buoys". The sounder records the
   * ground track like the other instruments, with one difference that is
   * the whole point of it: A CLIMATE IS A YEAR. Each pass is filed under
   * the season it was flown in (Weather.seasonOf: the year in four, from
   * the solstice), in a coverage of its own per season, so a record of a
   * world says both how much of it you have seen and how much of its year.
   * metSpan is the second number - the four seasons' coverage averaged -
   * and it is what a planner pays for (slice 4): a single summer's
   * overflight of a world says nothing about where its rain is in winter.
   *
   * Only where there is weather to read: a world with air and a climate
   * (Weather.climateOn). The grade (Combat.sounderLevel) sets the strip
   * and the reach: MET_SWATH times the survey scanner's swath, and grade 3
   * reads from MET_RANGE radii out, twice a scanner's. */
  var MET_SWATH = [0, 0.7, 1.0, 1.5], MET_RANGE = [0, 3.0, 3.0, 6.0];
  var MET_FIELDS = ['cellsW0', 'cellsW1', 'cellsW2', 'cellsW3'];
  function sounderLevel(ship) {
    var C = global.Combat;
    return C && C.sounderLevel ? C.sounderLevel(ship) : 0;
  }
  function metOn(body) {
    var W = global.Weather;
    return !!(W && W.climateOn && W.climateOn(body));
  }
  /* What a record spans of the year, 0..1: each season's coverage, averaged.
   * A world mapped whole in one season is 0.25; mapped whole in all four, 1. */
  function metSpan(rec) {
    if (!rec) return 0;
    return ((rec.covW0 || 0) + (rec.covW1 || 0) + (rec.covW2 || 0) + (rec.covW3 || 0)) / 4;
  }
  /* THE CLIMATE OF A WORLD, cell by cell, in one season: Weather.climateAtFixed
   * at each cell's centre with the sun at that season's middle (+tilt, 0,
   * -tilt, 0). `wet` (Float32, the cloud multiplier, 1 = the world's mean)
   * and `stormy` (0..1). Built once per world and season, on first ask:
   * the scanner's CLIMATE layer only asks for the seasons you have flown. */
  var MET_CACHE = new WeakMap();
  function climateMap(body, sys, season) {
    var W = global.Weather;
    if (!body || !W || !W.climateAtFixed || !metOn(body) || !(season >= 0 && season < 4)) return null;
    var hit = MET_CACHE.get(body);
    if (!hit || hit.sys !== sys) { hit = { sys: sys, s: [] }; MET_CACHE.set(body, hit); }
    if (hit.s[season]) return hit.s[season];
    var fr = spinFrame(body, 0), sub = (W.obliquity ? W.obliquity(body, sys) : 0) * W.SEASON_SUN[season];
    var wet = new Float32Array(NCELL), stormy = new Float32Array(NCELL);
    for (var i = 0; i < NCELL; i++) {
      var c = W.climateAtFixed(body, cellBodyFixed(fr, i), sub);
      wet[i] = c.wet; stormy[i] = c.stormy || 0;
    }
    hit.s[season] = { wet: wet, stormy: stormy, sub: sub };
    return hit.s[season];
  }
  /* THE SKY NOW (2026-11-22, the scanner's WEATHER layer). Astra: "weather
   * data should be shown in the planetary scan view" - live, and a
   * forecast. Not a record: the sounder reads the sky as it is, over the
   * whole disc it can see from orbit, so any grade shows all of it; what
   * the grade buys is how far ahead it will say (SKY_AHEAD hours: the
   * forecast is Weather.skyMap at a later t, exact, so the limit is the
   * instrument's, not the arithmetic's). On a coarser grid than the
   * survey's (SKY_STEP cells to a side, 2 degrees): 16,200 samples, not
   * 64,800, and the field it draws does not vary finer than that. Kept per
   * world and per game minute, so the picture does not rebuild every frame. */
  var SKY_STEP = 2, SKY_LAT = LAT_BINS / SKY_STEP, SKY_LON = LON_BINS / SKY_STEP;
  var SKY_AHEAD = [0, 3, 6, 12];          // hours of forecast by sounder grade
  var SKY_DIRS = new WeakMap(), SKY_NOW = new WeakMap();
  function skyDirs(body) {
    var hit = SKY_DIRS.get(body);
    if (hit) return hit;
    var fr = spinFrame(body, 0), out = [];
    for (var la = 0; la < SKY_LAT; la++) {
      var lat = -Math.PI / 2 + (la + 0.5) * Math.PI / SKY_LAT, cl = Math.cos(lat), sl = Math.sin(lat);
      for (var lo = 0; lo < SKY_LON; lo++) {
        var ln = (lo + 0.5) * 2 * Math.PI / SKY_LON, a = cl * Math.cos(ln), b = cl * Math.sin(ln);
        out.push({ x: a * fr.e1.x + b * fr.e2.x + sl * fr.n.x,
                   y: a * fr.e1.y + b * fr.e2.y + sl * fr.n.y,
                   z: a * fr.e1.z + b * fr.e2.z + sl * fr.n.z });
      }
    }
    SKY_DIRS.set(body, out);
    return out;
  }
  function skyNow(body, sys, t) {
    var W = global.Weather;
    if (!body || !W || !W.skyMap || !metOn(body)) return null;
    var tq = Math.floor(t / 60) * 60, hit = SKY_NOW.get(body);
    if (hit && hit.t === tq && hit.sys === sys) return hit.map;
    var map = W.skyMap(body, sys, tq, skyDirs(body));
    SKY_NOW.set(body, { t: tq, sys: sys, map: map });
    return map;
  }
  /* The coarse cell a survey cell falls in. */
  function skyCell(ci) {
    var la = (ci / LON_BINS) | 0, lo = ci - la * LON_BINS;
    return ((la / SKY_STEP) | 0) * SKY_LON + ((lo / SKY_STEP) | 0);
  }
  function skyAhead(ship) { return SKY_AHEAD[Math.max(0, Math.min(3, sounderLevel(ship)))] || 0; }

  /* Which seasons a record has any of, as a list of indices. */
  function metSeasons(rec, floor) {
    var out = [];
    for (var s = 0; s < 4; s++) if ((rec && rec['covW' + s] || 0) > (floor || 0.01)) out.push(s);
    return out;
  }

  /* The instrument's grade. 0: none. 1: survey scanner (ores, ice,
   * hydrogen). 2: gamma spectrometer (+ fissiles). 3: deep survey array
   * (+ rare metals, and tonnes). */
  function level(ship) {
    var C = global.Combat;
    return C && C.surveyLevel ? C.surveyLevel(ship) : 0;
  }

  /* Switched on and spun up (Combat.surveyRunning, the survey switch).
   * A Combat with no switch in it - the suites' stand-ins, which give an
   * instrument grade and nothing else - is one from before the switch,
   * and reads as running, as every instrument did then. Without combat.js
   * at all there is no instrument, and level() is already 0. */
  function running(ship) {
    var C = global.Combat;
    if (C && !C.surveyRunning) return true;
    return !!(C && C.surveyRunning(ship));
  }

  /* Does the fitted array model its own ship's field (Combat.surveyQuiet)?
   * Only the Guild's does, and it is the whole of what grade 4 means. */
  function quietArray(ship) {
    var C = global.Combat;
    return !!(C && C.surveyQuiet && C.surveyQuiet(ship));
  }

  /* RANGE: within three radii of a world's centre is "in orbit about it"
   * for surveying. The swath is half the angle to the horizon - wide from
   * high up, narrow down low - and never more than about 35 degrees. */
  var RANGE_R = 3.0;
  /* GRADE 4 READS WIDER (2026-11-11), and 2026-11-12 is when it got a
   * reason. Not a bigger aperture - the same aperture, compensated for
   * the ship's own field (Combat.surveyQuiet), so the cells nearest the
   * edge of a pass are usable instead of being thrown away as noise.
   * A third again, which over a whole world is the difference between
   * three orbits and two. */
  var WIDE_GRADE = 4, WIDE_MUL = 1.33;
  function swathAt(R, rad, lvl) {
    var horizon = Math.acos(Math.max(-1, Math.min(1, R / Math.max(rad, R * 1.0001))));
    var w = horizon * 0.5 * ((lvl >= WIDE_GRADE) ? WIDE_MUL : 1);
    return Math.max(0.035, Math.min(0.6, w));
  }

  /* WHY NOTHING IS BEING MAPPED, in words, or '' when something is
   * (2026-12-27). The step below maps nothing at a berth, too high, or with
   * the ship running dark, and the scanner used to show an empty map with
   * SURVEY ON under it and no reason (doctrine 5). One answer for every page
   * that shows the map. */
  function idleWhy(G, sys, t) {
    var C = global.Combat, ship = G.ship, Sim = global.Sim, V = global.V;
    if (!ship || !sys || !Sim || !V) return '';
    if (!running(ship)) {
      return C.surveyState && C.surveyState(ship) === 'spin' ? 'instruments spinning up' : 'survey is off, Shift+M switches it on';
    }
    if (ship.docked) return 'docked, it maps once you undock';
    if (ship.landed) return 'on the ground, it maps from orbit';
    var lvl = level(ship), hush = lvl > 0 && ship.silent && !quietArray(ship);
    if (hush && !magLevel(ship) && !sounderLevel(ship)) return 'the array is shut down while you run dark';
    var near = null, nr = Infinity;
    (sys.bodies || []).forEach(function (b) {
      if (b.kind !== 'planet' && b.kind !== 'moon') return;
      var r = V.dist(Sim.bodyPosition(b, sys, t), ship.pos) / b.radius;
      if (r < nr) { nr = r; near = b; }
    });
    if (!near || nr < RANGE_R) return '';
    if (G._surveyNow && !lvl && !magLevel(ship)) return '';       // a sounder alone reads further out
    return nr > 20 ? 'no world in reach, orbit within ' + RANGE_R + ' radii of one'
                   : 'too high over ' + near.name + ', ' + (Math.floor(nr * 10) / 10).toFixed(1) + ' radii; it maps within ' + RANGE_R;
  }

  function recordFor(G, sys, key, name, kind) {
    G.surveys = G.surveys || {};
    var rec = G.surveys[key];
    if (!rec) {
      rec = G.surveys[key] = { key: key, star: (G.here && G.here.id) || null, name: name, kind: kind,
                               cells: '', cov: 0, t: null, grade: 0, soldCov: 0,
                               cells2: '', cov2: 0, soldCov2: 0,
                               cellsF: '', covF: 0, soldCovF: 0, v: 2 };
    }
    return rec;
  }
  function keyOf(G, id) { return ((G.here && G.here.id) || 'sys') + ':' + id; }

  /* One frame of surveying. Returns a list of messages (milestones).
   * `opts.boostP` (2027-01-01) states the boost's chance outright, for the
   * measuring tool and the suite; the game never passes it. */
  function step(G, sys, t, dt, opts) {
    var msgs = [];
    var lvl = level(G.ship), hasMag = magLevel(G.ship);
    /* RUNNING DARK (2026-11-12). An array that cannot account for its
     * own hull cannot be run with the radiators shut: it is a powered
     * instrument and the power is the part you cannot hide. The Guild's
     * shielded array already models its own emission, so it is the one
     * that stays on - which is what its grade 4 is for, and it needs
     * the shroud suite before it means anything.
     *
     * THE MAGNETOMETER IS UNTOUCHED, and that is the point Astra was
     * making: the coil listens. Its draw is small and it transmits
     * nothing, so mapping a field while dark tells nobody anything. */
    if (lvl && G.ship.silent && !quietArray(G.ship)) {
      if (!G._surveyHush) {
        G._surveyHush = true;
        msgs.push('Array shut down - it cannot see past your own hull with the radiators shut');
      }
      lvl = 0;
    } else if (G._surveyHush && !G.ship.silent) {
      G._surveyHush = false;
    }
    var met = sounderLevel(G.ship);
    if ((!lvl && !hasMag && !met) || !sys || !G.ship || G.ship.docked || G.ship.landed) { G._surveyPrev = null; return msgs; }
    var Sim = global.Sim, V = global.V;
    if (!Sim || !V) return msgs;
    var ship = G.ship;
    /* The world you are in orbit about: the nearest planet or moon within
     * RANGE_R of its own radius - or a limb sounder's MET_RANGE, which
     * reads further out (and then only the sounder reads, below). */
    var reach = Math.max(RANGE_R, MET_RANGE[met] || 0);
    var best = null, bd = Infinity;
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind !== 'planet' && b.kind !== 'moon') continue;
      var bp = Sim.bodyPosition(b, sys, t);
      var d = V.dist(bp, ship.pos);
      if (d < b.radius * reach && d / b.radius < bd) { bd = d / b.radius; best = { b: b, pos: bp }; }
    }
    /* Past a scanner's reach only the sounder reads. */
    if (best && bd >= RANGE_R) { lvl = 0; hasMag = 0; }
    if (best && !lvl && !hasMag && !(met && metOn(best.b))) best = null;
    G._surveyNow = null;
    if (best) {
      var body = best.b, rec = recordFor(G, sys, keyOf(G, body.id), body.name, 'world');
      G._surveyNow = rec.key;
      migrateRec(rec);
      /* The ground track, for the scanner screen: the cell under the ship
       * each time it changes. Transient (G._ names are not saved). */
      var trk = G._track;
      if (!trk || trk.key !== rec.key) trk = G._track = { key: rec.key, pts: [] };
      var tcell = cellOfWorld(body, V.norm(V.sub(ship.pos, best.pos)), t);
      if (trk.pts[trk.pts.length - 1] !== tcell) { trk.pts.push(tcell); if (trk.pts.length > 720) trk.pts.shift(); }
      /* THE SWITCH (2026-12-12, Astra's playtest): the instruments map
       * only while switched on and spun up (Combat.surveyRunning). Off,
       * the world under you is still the one the scanner screen shows -
       * and the ground track still drawn - but nothing is marked, so a
       * warp at a million times past an idle array maps nothing. */
      if (!running(G.ship)) { G._surveyPrev = null; return msgs; }
      var cells = lvl ? cellsOf(rec) : null, before = rec.cov;
      var cellsM = hasMag ? cellsOf(rec, 'cellsM') : null, gainedM = 0;
      var cellsF = lvl >= 2 ? cellsOf(rec, 'cellsF') : null, gainedF = 0;
      var cells2 = lvl >= 3 ? cellsOf(rec, 'cells2') : null, gained2 = 0;
      /* The sounder: this season's own coverage, and the union of all. */
      var season = met && metOn(body) && global.Weather && global.Weather.seasonOf ? global.Weather.seasonOf(body, sys, t) : -1;
      var cellsW = season >= 0 ? cellsOf(rec, 'cellsW') : null, cellsWs = season >= 0 ? cellsOf(rec, MET_FIELDS[season]) : null, gainedW = 0;
      var bs = Sim.bodyState(body, sys, t);
      var rel = V.sub(ship.pos, bs.pos), vrel = V.sub(ship.vel, bs.vel);
      var r = len(rel), h = cross(rel, vrel), hl = len(h);
      var fr = spinFrame(body, t); fr.t = t;
      var period = body.rotation && body.rotation.period;
      var w = swathAt(body.radius, r, lvl);
      var dir = scale(rel, 1 / r);
      var wW = cellsW ? Math.max(0.025, Math.min(0.9, swathAt(body.radius, r, 0) * MET_SWATH[met])) : 0;
      /* THE POWER BOOST (2027-01-01, above markAt): one chance for the
       * frame, from what the ship is sending, and one table per instrument
       * family - the three ore arrays share theirs, the sounder's two share
       * theirs. No boost, no tables, and every markAt below is the call it
       * always was (an undefined last argument). */
      var bP = opts && typeof opts.boostP === 'number' ? opts.boostP : boostOf(G.ship);
      var bstO, bstM, bstW;
      if (bP > 0) {
        var wOut = boostReach(w, body.radius, r);
        if (cells) bstO = { p: bP, tab: boostTable(boostTag(sys, body, 'ore')), wOut: wOut };
        if (cellsM) bstM = { p: bP, tab: boostTable(boostTag(sys, body, 'mag')), wOut: wOut };
        if (cellsW) bstW = { p: bP, tab: boostTable(boostTag(sys, body, 'met')), wOut: boostReach(wW, body.radius, r) };
      }
      var gained = cells ? markAt(cells, fr, dir, t, period, w, bstO) : 0;
      if (cellsM) gainedM += markAt(cellsM, fr, dir, t, period, w, bstM);
      if (cellsF) gainedF += markAt(cellsF, fr, dir, t, period, w, bstO);
      if (cells2) gained2 += markAt(cells2, fr, dir, t, period, w, bstO);
      if (cellsW) { gainedW += markAt(cellsWs, fr, dir, t, period, wW, bstW); markAt(cellsW, fr, dir, t, period, wW, bstW); }
      /* THE ARC SWEPT THIS FRAME, walked back from here. */
      if (hl > 1e-12 && dt > 0) {
        var omega = hl / (r * r), sweep = omega * dt;
        var k = scale(h, 1 / hl), stepA = (cellsW ? Math.min(w, wW) : w) * 0.8;
        var n = Math.min(4000, Math.ceil(sweep / stepA));
        for (var s2 = 1; s2 <= n; s2++) {
          var back = Math.min(sweep, s2 * stepA);
          var dBack = rotate(dir, k, -back), tBack = t - back / omega;
          if (cells) gained += markAt(cells, fr, dBack, tBack, period, w, bstO);
          if (cellsM) gainedM += markAt(cellsM, fr, dBack, tBack, period, w, bstM);
          if (cellsF) gainedF += markAt(cellsF, fr, dBack, tBack, period, w, bstO);
          if (cells2) gained2 += markAt(cells2, fr, dBack, tBack, period, w, bstO);
          if (cellsW) { gainedW += markAt(cellsWs, fr, dBack, tBack, period, wW, bstW); markAt(cellsW, fr, dBack, tBack, period, wW, bstW); }
        }
      }
      if (gainedW) {
        var key0 = 'covW' + season, bW = rec[key0] || 0;
        rec[MET_FIELDS[season]] = packCells(cellsWs);
        rec[key0] = coverageOf(cellsWs);
        rec.cellsW = packCells(cellsW);
        rec.covW = coverageOf(cellsW);
        rec.tW = t;
        rec.gradeW = Math.max(rec.gradeW || 0, met);
        var sname = (global.Weather.SEASON_NAMES || [])[season] || 'season ' + (season + 1);
        [0.25, 0.5, 0.75, 0.95].forEach(function (m3) {
          if (bW < m3 && rec[key0] >= m3) {
            msgs.push('WEATHER  ' + body.name + ' - ' + sname + ' ' + Math.round(m3 * 100) + '% recorded, ' +
                      metSeasons(rec, 0.25).length + ' of 4 seasons');
          }
        });
      }
      if (gainedM) {
        rec.cellsM = packCells(cellsM);
        rec.covM = coverageOf(cellsM);
        rec.tM = t;
        [0.25, 0.5, 0.75, 0.95].forEach(function (m2) {
          if ((rec.covM - 0) >= m2 && !((rec._covMBefore || 0) >= m2)) msgs.push('MAGNETIC  ' + body.name + ' - ' + Math.round(m2 * 100) + '% mapped');
        });
        rec._covMBefore = rec.covM;
      }
      if (gainedF) {
        rec.cellsF = packCells(cellsF);
        rec.covF = coverageOf(cellsF);
      }
      if (gained2) {
        rec.cells2 = packCells(cells2);
        rec.cov2 = coverageOf(cells2);
      }
      /* Re-flying mapped ground with a better instrument gains nothing in
       * the common class, but it is still a better survey. */
      if (gainedF || gained2) rec.grade = Math.max(rec.grade || 0, lvl);
      if (gained) {
        rec.cells = packCells(cells);
        rec.cov = coverageOf(cells);
        ageIn(rec, before - (rec.soldCov || 0), rec.cov - (rec.soldCov || 0), t);
        rec.t = t;
        rec.grade = Math.max(rec.grade || 0, lvl);
        [0.25, 0.5, 0.75, 0.95].forEach(function (m) {
          if (before < m && rec.cov >= m) msgs.push('SURVEY  ' + body.name + ' — ' + Math.round(m * 100) + '% mapped');
        });
        /* A ring lies in its planet's equator: an orbit that maps the
         * equatorial band maps the ring. */
      }
      if (gained || gainedF || gained2) {
        if (body.ring) {
          var rr = recordFor(G, sys, keyOf(G, body.id + ':ring'), body.name + ' ring', 'ring');
          migrateRec(rr);
          var rb = rr.cov;
          rr.cov = Math.max(rr.cov, bandCoverage(cells));
          if (cellsF) rr.covF = Math.max(rr.covF || 0, bandCoverage(cellsF));
          if (cells2) rr.cov2 = Math.max(rr.cov2, bandCoverage(cells2));
          if (cellsF || cells2) rr.grade = Math.max(rr.grade || 0, lvl);
          if (rr.cov > rb) {
            ageIn(rr, rb - (rr.soldCov || 0), rr.cov - (rr.soldCov || 0), t);
            rr.t = t; rr.grade = Math.max(rr.grade || 0, lvl);
          }
          if (rb < 0.95 && rr.cov >= 0.95) msgs.push('SURVEY  ' + body.name + ' ring — mapped');
        }
      }
    }
    /* BELTS: field by field, by flying through them. */
    var Rg = global.Rings;
    (sys.belts || []).forEach(function (belt) {
      if (!belt.fields || !belt.fields.length || !Rg || !Rg.fieldCenter) return;
      var brec = null;
      for (var f = 0; f < belt.fields.length; f++) {
        var fld = belt.fields[f];
        var c = Rg.fieldCenter(fld, sys, t);
        if (!c || V.dist(c.pos, ship.pos) > (fld.radius || 50) * 1.5) continue;
        brec = brec || recordFor(G, sys, keyOf(G, belt.id), belt.name, 'belt');
        brec.fields = brec.fields || {};
        migrateRec(brec);
        brec.fieldsF = brec.fieldsF || {};
        brec.fields2 = brec.fields2 || {};
        if (lvl >= 2 && !brec.fieldsF[f]) {
          brec.fieldsF[f] = 1;
          brec.covF = Object.keys(brec.fieldsF).length / belt.fields.length;
          brec.grade = Math.max(brec.grade || 0, lvl);
        }
        if (lvl >= 3 && !brec.fields2[f]) {
          brec.fields2[f] = 1;
          brec.cov2 = Object.keys(brec.fields2).length / belt.fields.length;
          brec.grade = Math.max(brec.grade || 0, lvl);
        }
        if (!brec.fields[f]) {
          brec.fields[f] = 1;
          var before2 = brec.cov;
          brec.cov = Object.keys(brec.fields).length / belt.fields.length;
          ageIn(brec, before2 - (brec.soldCov || 0), brec.cov - (brec.soldCov || 0), t);
          brec.t = t; brec.grade = Math.max(brec.grade || 0, lvl);
          msgs.push('SURVEY  ' + belt.name + ' — ' + (fld.name || 'field') + ' mapped (' +
                    Math.round(brec.cov * 100) + '% of the belt)');
          if (before2 < 1 && brec.cov >= 1) msgs.push('SURVEY  ' + belt.name + ' — complete');
        }
      }
    });
    return msgs;
  }

  /* ---- THE MAGNETIC FIELD (2026-11-10) ------------------------------------
   * One number per one-degree cell, in the same body-fixed frame as every
   * other map here, and nothing stored: it is a function of the world.
   *   - the planet's own DIPOLE, if it has a field (body.magnetosphere):
   *     strength x sqrt(1 + 3 sin^2(magnetic latitude)) / 2, so the poles
   *     read twice what the magnetic equator does, as they do;
   *   - ANOMALIES over the buried bodies the interior holds (planetary
   *     interiors slice 3, 2026-11-22). They used to be the ore-grade map,
   *     every province a bump whatever it was made of; now a body is heard
   *     only if its composition is magnetic (iron loud, sulphide half as
   *     loud, the rare-metal mixes faint; fissile, ice and salt silent) and
   *     it sits above the Curie depth, where rock is cool enough to hold a
   *     magnetisation. A province is ore spread through the crust over its
   *     whole patch, so it reads as a broad rise the width of the patch. A
   *     buried body is a lump: its anomaly is about as wide as it is deep
   *     and falls as (size/depth)^3, the dipole law, so a deep body is far
   *     quieter to a coil than it is to a gravimeter (which loses only the
   *     square).
   *   - REMANENCE on a world whose dynamo has died: patches of old field
   *     frozen into the crust when it cooled (Mars's southern highlands).
   *     Broad, faint, and no ore under them - a trap for the hasty.
   * A world with no dipole still has its anomalies, which is what makes
   * the magnetometer worth carrying on a dead rock.
   * The field is on a 0..~1.2 scale, NT_PER nanotesla to the unit (1.0 is
   * an Earth-strength polar field); gas giants top the scale.
   * Field lines are the footprints of the dipole's lines on the surface:
   * the magnetic meridians, running pole to pole. */
  var MAG_CACHE = new WeakMap();
  var ANOMALY = 0.30;
  var NT_PER = 50000;
  var MAG_SIGMA_MIN = 0.018;     // radians, a cell wide: any narrower and a lump falls between cell centres
  var REMN_SCALE = 0.6;
  function magSources(body, sys, gm) {
    var In = global.Interior, I = In && In.of ? In.of(body, sys) : null;
    var list = [], R = body.radius || 1;
    if (!I) return { list: list, I: null };
    (I.bodies || []).forEach(function (m) {
      if (!m.magnetic) return;
      if (m.kind === 'province') {
        var pr = gm && gm.provinces && gm.provinces[+m.id.slice(4)];
        if (!pr) return;
        /* pr.w, not the gravity source's 0.55 x w: the strongest province
         * reads what the old ore anomaly read at its centre, if it is iron. */
        list.push({ m: m, c: pr.c, sig: pr.r, amp: ANOMALY * pr.w * m.mag, broad: true });
      } else {
        var z = Math.max(m.zKm, m.radKm), q = m.radKm / z;
        list.push({ m: m, c: m.c, sig: Math.max(MAG_SIGMA_MIN, z / R),
                    amp: ANOMALY * m.mag * q * q * q, broad: false, depthKm: z });
      }
    });
    if (I.remanence > 0 && !I.dynamo) {
      var tag = (sys.seedTag || sys.name || (sys.star && sys.star.id) || '') + '|' + body.id + '|mag:remn';
      var n = 3 + Math.floor(hash01(tag + '#') * 5);
      for (var k = 0; k < n; k++) {
        list.push({ m: null, c: sphereDir(tag + k), sig: 0.15 + 0.35 * hash01(tag + k + 'r'),
                    amp: I.remanence * REMN_SCALE * ANOMALY * (0.4 + 0.6 * hash01(tag + k + 'w')),
                    broad: true, remanent: true });
      }
    }
    return { list: list, I: I };
  }
  function magMap(body, sys) {
    if (!body || (body.kind !== 'planet' && body.kind !== 'moon')) return null;
    var hit = MAG_CACHE.get(body);
    if (hit && hit.sys === sys) return hit;
    var W = global.Weather, m = body.magnetosphere || null;
    var ax = (m && W && W.magneticAxis) ? W.magneticAxis(body) : null;
    var gm = groundMap(body, sys), ms = magSources(body, sys, gm), src = ms.list;
    var fr = spinFrame(body, 0), field = new Float32Array(NCELL), anom = new Float32Array(NCELL);
    var top = 0, lo = Infinity;
    for (var i = 0; i < NCELL; i++) {
      var b = 0, a = 0, cc = CELL_CENTRES[i];
      if (ax) {
        var p = cellBodyFixed(fr, i), sl = dot(p, ax);
        b = m.strength * Math.sqrt(1 + 3 * sl * sl) / 2;
      }
      for (var j = 0; j < src.length; j++) {
        var s = src[j], d = dot3(cc, s.c);
        if (d < 0) continue;                       // the far side hears nothing
        var ang = Math.acos(Math.min(1, d)) / s.sig;
        if (ang < 4) a += s.amp * Math.exp(-ang * ang);
      }
      anom[i] = a; b += a;
      field[i] = b;
      if (b > top) top = b;
      if (b < lo) lo = b;
    }
    var I = ms.I;
    var out = { sys: sys, field: field, anom: anom, max: top, min: lo === Infinity ? 0 : lo, axis: ax,
                strength: m ? m.strength : 0, dipole: !!ax, sources: src,
                remanence: !!(I && I.remanence > 0 && !I.dynamo),
                curieKm: I ? I.curieKm : null };
    MAG_CACHE.set(body, out);
    return out;
  }
  /* THE MAGNETOMETER'S CONTACT LIST, beside the gravimeter's: the bodies
   * whose highs it has heard over ground it has flown. Readings only
   * (Astra's decision 2): how strong in nanotesla, where, and how deep the
   * width of the high says it is - the half-width of a lump's anomaly is
   * about its depth, a rule every field geophysicist carries. What it is
   * made of the coil cannot say. A province the spectrometer also reads is
   * explained, as on the gravimeter; a buried one never is. `rec` limits
   * it to what the coil has swept; pass null for the whole truth. */
  var MAG_FLOOR_NT = 100;
  function magContacts(body, sys, rec, surveyLvl) {
    var mm = magMap(body, sys);
    if (!mm) return [];
    var sl = surveyLvl || 0, out = [];
    (mm.sources || []).forEach(function (s) {
      if (!s.m) return;                          // remanence: crust, not a contact
      var nT = s.amp * NT_PER;
      if (nT < MAG_FLOOR_NT) return;
      var lat = Math.asin(Math.max(-1, Math.min(1, s.c[2]))), lon = Math.atan2(s.c[1], s.c[0]);
      var cell = cellOfLatLon(lat, lon);
      if (rec && !magRead(rec, cell)) return;
      var cls = s.m.comp === 'rare' ? 3 : 1;
      out.push({ id: s.m.id, kind: s.m.kind, lat: lat, lon: lon, cell: cell, nT: Math.round(nT),
                 broad: s.broad,
                 /* The width of the high, read as depth. A broad province
                  * says "near the surface, spread out", not a number. */
                 depthKm: s.broad ? null : Math.round(s.depthKm),
                 widthKm: Math.round(s.sig * (body.radius || 1) * 2),
                 explained: !!s.m.surface && sl >= cls });
    });
    out.sort(function (a, b) { return b.nT - a.nT; });
    return out;
  }
  function describeMag(c) {
    var t = '+' + (c.nT >= 1000 ? (c.nT / 1000).toFixed(1) + 'k' : String(c.nT)) + ' nT';
    if (c.broad) return t + ' · broad, ' + c.widthKm + ' km wide, shallow';
    return t + ' · about ' + c.depthKm + ' km down';
  }
  function fieldAt(body, sys, cell) {
    var mm = magMap(body, sys);
    return mm ? mm.field[cell] : 0;
  }
  /* Has the magnetometer read this cell? */
  function magRead(rec, cell) {
    return !!rec && !!cellsOf(rec, 'cellsM')[cell];
  }
  /* The surface footprints of the dipole's field lines: `n` magnetic
   * meridians, each a list of [lat, lon] in radians from the world's
   * magnetic pole to its antipode, and where the two poles are. Empty for
   * a world with no dipole. */
  function fieldLines(body, sys, n) {
    var mm = magMap(body, sys);
    if (!mm || !mm.axis) return { lines: [], poles: [] };
    var ax = mm.axis, fr = spinFrame(body, 0);
    var h = Math.abs(ax.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var u = cross(ax, h); u = scale(u, 1 / (len(u) || 1));
    var v = cross(ax, u);
    function ll(p) {
      var z = Math.max(-1, Math.min(1, dot(p, fr.n)));
      return [Math.asin(z), Math.atan2(dot(p, fr.e2), dot(p, fr.e1))];
    }
    var lines = [], N = n || 12, STEPS = 90;
    for (var k = 0; k < N; k++) {
      var ph = 2 * Math.PI * k / N, d = add(scale(u, Math.cos(ph)), scale(v, Math.sin(ph))), pts = [];
      for (var s2 = 0; s2 <= STEPS; s2++) {
        var th = Math.PI * s2 / STEPS;
        pts.push(ll(add(scale(ax, Math.cos(th)), scale(d, Math.sin(th)))));
      }
      lines.push(pts);
    }
    return { lines: lines, poles: [ll(ax), ll(scale(ax, -1))] };
  }

  /* ---- THE SYSTEM SWEEP (2026-11-10) -------------------------------------
   *
   * Astra: "we can use the magnetometer to detect space ports in systems you
   * don't have a chart for, especially for classified military or corporate
   * outposts."
   *
   * The same instrument, pointed outward instead of down. A port is a power
   * plant: reactors, pumps, a dock's handling gear, and in a yard a coil
   * big enough to throw a hull. All of that is a magnetic source, and out
   * where a black site hides there is nothing else it could be - which is
   * the honest reason this works at all, and the reason it works BEST
   * exactly where the chart is emptiest.
   *
   * WHAT IT IS NOT: a chart. The sweep hears that something powered is out
   * there and roughly where; it does not know its name, its flag or its
   * prices until you have closed enough for the fix to tie down, and the
   * game's standing rule - that a port list is not remotely observable the
   * way a star's spectrum is - survives that, because you still have to go
   * and look.
   *
   * INVERSE SQUARE, and that is the whole difficulty curve: a source four
   * times further away reads a sixteenth as loud, so a sweep from the inner
   * system hears the big inner ports and a mutter from the dark, and you
   * find the mutter by flying at it and sweeping again.
   */
  var SWEEP_SECONDS = 6;           // sim seconds for a sweep at full power
  var SWEEP_POWER = 2.5;           // MW it wants; less free, and it runs slow
  /* THE SCALE IS THE SYSTEM'S, NOT A STATION'S, and the first pass got this
   * wrong by three orders of magnitude: quoting a field at a million
   * kilometres gave the coil a useful reach of about 20 Mkm inside systems
   * that are three or four THOUSAND Mkm across, so a black site could not
   * be heard until you were already parked next to it. Quoted at a
   * thousand Mkm instead, which is roughly the inner system's own width, a
   * site mutters from anywhere in its own system and ties down inside
   * about 350 Mkm - audible the moment you arrive, so you know there is
   * something out there, and findable only by flying most of the way at it.
   * Measured, not guessed: see Claude outputs/measure-sweep.cjs. */
  var SWEEP_FLOOR = 0.25;          // quietest signal the coil can pick out
  var FIX_SPAN = 3;                // decades of signal from the floor to a certain fix
  var FIX_GOOD = 0.72;             // fix quality that ties a contact down
  var REF_KM = 1e9;                // the range a source's field is quoted at

  /* How loud a port is. Size first - a berth is a building and a yard is a
   * district - then what it does: a refinery and a shipyard run plant that
   * a quiet orbital dormitory does not, and a classified site runs its own
   * reactor because it cannot buy power off anybody's grid without the
   * invoice saying where it went. */
  var ROLE_FIELD = {
    shipyard: 2.3, mining: 1.5, reprocessing: 1.9, milfuel: 2.2, fab: 2.0,
    foundry: 2.2, powdermill: 0.8, partsworks: 1.8, arsenal: 1.9,
    refinery: 1.9, industrial: 1.7, farm: 0.8, orbital: 1.0, colony: 1.1
  };
  function sourceField(port) {
    if (!port) return 0;
    var r = port.radius || 0.5;
    /* Square root of size: a station twice as wide is not twice the plant,
     * it is a bit more plant and a lot more corridor. */
    var base = 0.9 + 2.1 * Math.sqrt(Math.min(4, r / 1.2));
    var role = port.market && port.market.role ? ROLE_FIELD[port.market.role] : null;
    base *= (role || 1.0);
    /* A surface port sits in a world's own field and under its crust, and
     * both bury it: a pad is much harder to hear from orbit than a station
     * of the same size hanging in clean space. */
    if (port.surface) base *= port.underground ? 0.25 : 0.45;
    /* AND THIS IS WHY THE MAGNETOMETER IS THE TOOL. A site that is hiding
     * runs quiet in every band it can control - no beacon, no transponder,
     * no lights - but it has no grid to draw on, so it carries its own
     * reactor, and a reactor's steady field is the one emission you cannot
     * turn off or paint over. It is small, so it is faint; it is unshielded
     * where it counts, so it is there. Loud for its size, and the only
     * artificial thing for a hundred million kilometres. */
    if (port.classified) base *= 1.5;
    return base;
  }

  /* Everything a coil at `pos` can hear, loudest first. `lvl` is the
   * magnetometer's grade (1 for the only one that exists today), kept so a
   * better instrument can be fitted later without moving this. */
  function sweepContacts(sys, pos, lvl, t) {
    var out = [], V = global.V, Sim = global.Sim;
    if (!sys || !pos || !V || !Sim) return out;
    var gain = 0.8 + 0.4 * (lvl || 1);
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var port = ports[i];
      var f = sourceField(port);
      if (!(f > 0)) continue;
      var pp = Sim.bodyPosition(port, sys, t);
      var d = V.dist(pp, pos);
      if (!(d > 0)) d = 1;
      /* Inverse square off a quoted range, so the numbers stay human: a
       * field of 1 reads 1 at a million kilometres. */
      var sig = gain * f * (REF_KM / d) * (REF_KM / d);
      if (sig < SWEEP_FLOOR) continue;
      /* How well the bearing ties down, over FIX_SPAN decades of signal: a
       * loud source is a point, a faint one is a direction with a shrug in
       * it. Decades rather than a ratio, because inverse square over a
       * system's width spans six orders of magnitude and anything linear
       * is either deaf at one end or saturated at the other. */
      var q = Math.max(0, Math.min(1, (Math.log(sig / SWEEP_FLOOR) / Math.LN10) / FIX_SPAN));
      out.push({
        id: port.id, port: port, pos: pp, range: d, signal: sig, fix: q,
        /* An unlisted source is still a source; what it IS waits for the
         * fix, which is the whole shape of the find. */
        classified: !!port.classified,
        /* The error on where you think it is: a long way out at the edge of
         * hearing, a few hundred km when it is shouting at you. */
        error: d * (1 - q) * 0.55 + 200 * (1 - q)
      });
    }
    out.sort(function (a, b) { return b.signal - a.signal; });
    return out;
  }

  /* The key that finds things, in one call. Returns what happened and
   * leaves the readout on G.sweep; the caller says it out loud. */
  function runSweep(G, sys, t) {
    var lvl = magLevel(G.ship);
    if (!lvl) return { ok: false, why: 'no magnetometer fitted' };
    if (G.ship.docked) return { ok: false, why: 'the coil cannot read anything through a berth' };
    var C = global.Combat;
    var free = C && C.fitSummary ? C.fitSummary(G.ship).powerFree : SWEEP_POWER;
    /* Power buys TIME, not range: short of what it wants, the coil takes
     * longer to charge rather than hearing less. A quieter cost than
     * browning out the guns, and one you can choose to pay. */
    var share = Math.max(0.2, Math.min(1, (free + SWEEP_POWER) / (SWEEP_POWER * 2)));
    var secs = SWEEP_SECONDS / share;

    var contacts = sweepContacts(sys, G.ship.pos, lvl, t);
    var found = [], news = [];
    G.found = G.found || {};
    for (var i = 0; i < contacts.length; i++) {
      var c = contacts[i];
      if (c.fix < FIX_GOOD || !c.classified) continue;
      /* A fix this good IS the find: a position you can fly to, and the
       * instrument has earned the right to put it on the list. Only the
       * unlisted are written down - an ordinary port was never off the
       * list, and a found-set full of them is a save carrying the obvious. */
      var key = keyOf(G, c.id);
      /* PRESENCE, NOT TRUTH. The value stored is the epoch it was found
       * at, and epoch 0 is a real time - a career that finds something in
       * its first second stored a falsy 0 and re-found it on every sweep
       * forever. Caught by the suite rather than in play. */
      if (Object.prototype.hasOwnProperty.call(G.found, key)) continue;
      /* WHOSE IT IS, WRITTEN DOWN AT THE FIX (intel.js, 2026-11-10). The
       * record used to be the epoch alone, which is all "have I found
       * this" needs - but a fix you want to SELL has to say who it
       * belongs to and what sort of place it is, and the only moment
       * that is in hand is this one: a system four jumps away is not
       * regenerated to answer a question at a desk. A bare epoch from
       * an older career still reads as a find; it just has nobody to
       * sell it to, and the desk says so. */
      G.found[key] = {
        t: t,
        fac: (c.port && c.port.faction) || null,
        kind: (c.port && c.port.classified && c.port.classified.kind) || null,
        liv: (c.port && c.port.livery) || null,
        name: (c.port && c.port.name) || null,
        star: (G.here && G.here.id) || null,
        starName: (G.here && G.here.name) || null
      };
      found.push(c);
      news.push(c);
    }
    G.sweep = { star: (G.here && G.here.id) || 'sys', t: t, secs: secs, power: share,
                contacts: contacts.map(function (c) {
                  return { id: c.id, range: c.range, signal: c.signal, fix: c.fix,
                           error: c.error, classified: c.classified,
                           x: c.pos.x, y: c.pos.y, z: c.pos.z };
                }) };
    return { ok: true, secs: secs, share: share, contacts: contacts,
             found: found, news: news };
  }

  /* Has this installation been found? Anything not flagged classified was
   * never hidden, so the question only ever bites on the ones that were. */
  function foundPort(G, port) {
    if (!port || !port.classified) return true;
    if (!G || !G.found) return false;
    return Object.prototype.hasOwnProperty.call(G.found, keyOf(G, port.id));
  }

  /* ---- what a survey is worth --------------------------------------------
   * The Mining Guild buys what you have mapped that it has not already paid
   * you for, priced on what is there, how much of it you saw, how good the
   * instrument was, and how old the reading is. A year-old survey of a busy
   * world is worth less, and the guild says so. */
  /* Tuned in play, 2026-10-16: at 55 the Guild offered 26,950 cr for 60%
   * of one rich world with the deep array, and a system full of worlds
   * out-earned a milfuel run - the balance rule says a survey pays well
   * but never beats active hauling. At 20 a fully mapped rich world is
   * about 16k with the array and 10k with the scanner. */
  /* 20 until 2026-12-31. A SURVEY HAS TO BE A LIVING. Measured then
   * (tools/measure-charts.cjs, tools/measure-economy.cjs): the three best
   * worlds of a system, mapped end to end and sold to both offices, came to
   * 27,000 cr, against 36,000 to 54,000 for one good run in a 64 t hold - and
   * a run is one crossing where a survey is an orbit a world. At 36 the
   * same three come to a median of 42,000 over 120 systems (p10 20,000, p90
   * 82,000): what a good haul pays, for an instrument instead of a hold. A
   * mule's best run (98,000) still beats all but the richest systems, which
   * is the balance rule and still stands. */
  var BUY_RATE = 36;              // credits per unit grade per commodity-credit, roughly
  /* What the raise was, for whatever counts CREDITS as a measure of work
   * done: standing goes on being earned at the rate it was (guildCredit). */
  var RAISE = 1.8;
  var HALF_LIFE_DAYS = 180;
  function ageFactor(rec, now) {
    var tm = meanT(rec);
    if (tm === null || tm === undefined) return 0;
    var days = Math.max(0, (now - tm) / 86400);
    return Math.pow(0.5, days / HALF_LIFE_DAYS);
  }
  function targetFor(sys, rec) {
    var id = rec.key.split(':').slice(1).join(':');
    if (/:ring$/.test(id)) {
      var p = sys.byId[id.replace(/:ring$/, '')];
      return p ? { kind: 'ring', planet: p, name: p.name + ' ring' } : null;
    }
    var b = sys.byId && sys.byId[id];
    if (b) return b;
    var bl = (sys.belts || []).filter(function (x) { return x.id === id; })[0];
    return bl || null;
  }
  function value(rec, sys, now, cov) {
    var tgt = targetFor(sys, rec);
    if (!tgt) return 0;
    var Eco = global.Economy;
    var rows = deposits(tgt, sys);
    /* Each commodity is paid on the ground mapped by an instrument that
     * reads its class, and no other: a grade-1 survey of a rare-metal world
     * sells for its ore and its ice. The array-mapped part at full rate,
     * the rest at 0.6, as before. */
    var a2 = Math.max(0, arrayCov(rec) - soldArray(rec));
    var sum = 0;
    rows.forEach(function (r) {
      var base = Eco && Eco.BY_ID && Eco.BY_ID[r.cid] ? Eco.BY_ID[r.cid].base : 80;
      var cls = classOf(r.cid);
      var c = Math.max(0, covClass(rec, cls) - soldClass(rec, cls));
      if (cov !== undefined) c = Math.min(c, cov);
      var ca = Math.min(c, a2);
      sum += r.grade * base * (ca * 1.0 + (c - ca) * 0.6);
    });
    return Math.round(sum * BUY_RATE * ageFactor(rec, now) / 10) * 10;
  }
  function soldArray(rec) {
    if (typeof rec.soldCov2 === 'number') return rec.soldCov2;
    return (rec.grade || 0) >= 2 ? (rec.soldCov || 0) : 0;
  }

  /* THE SYSTEM A RECORD IS OF (2026-12-31): this one, or the one its star
   * makes, out of main.js's cache. Null for a star nobody can find - a
   * record out of a hand-made save - which is then worth nothing here. */
  function sysOf(G, sys, star) {
    if (star === ((G.here && G.here.id) || 'sys')) return sys;
    var st = G.galaxy && G.galaxy.byId && G.galaxy.byId[star], F = global.Fleet;
    return st && F && F.systemFor ? F.systemFor(st) : null;
  }
  /* Everything you have mapped ANYWHERE that the guild would pay for now.
   *
   * ANY DESK BUYS ANY SYSTEM'S (2026-12-31). It was this system's only, and
   * measured over 280 systems half of them have no port: the wild ones, where
   * the sheets are worth most, and where a survey could therefore not be sold
   * at all, ever, by anybody. A file is a file; it is carried in to a desk.
   *
   * The records from elsewhere are priced once an hour of game time and not
   * once a frame, since the SURVEY page asks every frame and a long career
   * has dozens. Nothing can change them while you are here but a sale. */
  function saleable(G, sys, now) {
    var here = (G.here && G.here.id) || 'sys', hour = Math.floor(now / 3600), far = G._svFar;
    function price(rec) {
      migrateRec(rec);
      if (!(unsoldAny(rec) > 0.02)) return null;
      var s = sysOf(G, sys, rec.star);
      var px = s ? value(rec, s, now) : 0;
      return px > 0 ? { rec: rec, price: px, away: rec.star !== here } : null;
    }
    var all = Object.keys(G.surveys || {}).map(function (k) { return G.surveys[k]; });
    if (!far || far.of !== G.surveys || far.here !== here || far.hour !== hour) {
      far = G._svFar = { of: G.surveys, here: here, hour: hour,
                         list: all.filter(function (r) { return r.star !== here; }).map(price).filter(Boolean) };
    }
    return all.filter(function (r) { return r.star === here; }).map(price).filter(Boolean).concat(far.list);
  }
  /* WHAT THE GUILD THINKS OF YOU (2026-11-11). One point per fifteen
   * thousand credits of survey data, because the Guild's good opinion is
   * made of exactly one thing: numbers it did not have before. Capped per
   * sale so that one enormous world does not buy the whole relationship. */
  var GUILD_PER = 15000;
  var GUILD_MAX_PER_SALE = 6;

  function guildCredit(G, total) {
    var M = global.Missions;
    if (!M || !M.bumpStanding || !(total > 0)) return 0;
    var up = Math.min(GUILD_MAX_PER_SALE, Math.floor(total / (GUILD_PER * RAISE)));
    if (up > 0) M.bumpStanding(G, 'guild', up);
    return up;
  }

  function sell(G, sys, now) {
    var list = saleable(G, sys, now), total = 0;
    list.forEach(function (s) {
      total += s.price;
      s.rec.soldCov = s.rec.cov;
      s.rec.soldCov2 = arrayCov(s.rec);
      s.rec.soldCovF = covClass(s.rec, 2);
      /* Nothing unsold is left, so the next ground gained starts its own date. */
      delete s.rec.tMean;
    });
    G._svFar = null;
    if (G.ship) G.ship.credits += total;
    var up = guildCredit(G, total);
    return { total: total, count: list.length, guild: up };
  }

  /* Grade words, for the scanner that does not do numbers. */
  function gradeWord(g) {
    return g >= 0.8 ? 'BONANZA' : g >= 0.55 ? 'RICH' : g >= 0.3 ? 'FAIR' : g >= 0.1 ? 'POOR' : 'TRACE';
  }
  function fmtTonnes(t) {
    if (!isFinite(t)) return 'no bottom to it';
    if (t >= 1e9) return (t / 1e9).toFixed(1) + ' Gt';
    if (t >= 1e6) return (t / 1e6).toFixed(0) + ' Mt';
    return Math.round(t / 1e3) + ' kt';
  }

  var Survey = {
    metalFactor: metalFactor, metallicityReading: metallicityReading, metallicityWord: metallicityWord,
    fmtFeh: fmtFeh, FEH_GAIN: FEH_GAIN, FEH_PRESENCE: FEH_PRESENCE, RPROCESS: RPROCESS,
    CIDS: CIDS, NAMES: NAMES, TABLE: TABLE, LAT_BINS: LAT_BINS, LON_BINS: LON_BINS, idleWhy: idleWhy, RANGE_R: RANGE_R,
    hash01: hash01, deposits: deposits, remaining: remaining,
    step: step, level: level, quietArray: quietArray, keyOf: keyOf, targetFor: targetFor,
    cellsOf: cellsOf, coverageOf: coverageOf, packCells: packCells, markAt: markAt, spinFrame: spinFrame,
    swathAt: swathAt, WIDE_GRADE: WIDE_GRADE, WIDE_MUL: WIDE_MUL,
    BOOST_K: BOOST_K, BOOST_CAP: BOOST_CAP, BOOST_NAMES: BOOST_NAMES, boostChance: boostChance, boostReach: boostReach,
    boostTable: boostTable, boostTag: boostTag, boostOf: boostOf, boostWords: boostWords,
    BUY_RATE: BUY_RATE, RAISE: RAISE, sysOf: sysOf,
    value: value, saleable: saleable, sell: sell, ageFactor: ageFactor,
    arrayCov: arrayCov, meanT: meanT, migrateRec: migrateRec, CELL_PAD: CELL_PAD,
    CLASS: CLASS, TOP: TOP, classOf: classOf, covClass: covClass, soldClass: soldClass,
    readable: readable, unsoldAny: unsoldAny,
    gradeWord: gradeWord, fmtTonnes: fmtTonnes,
    groundMap: groundMap, localGrade: localGrade, groundAt: groundAt, cellRead: cellRead,
    cellOfLatLon: cellOfLatLon, cellOfWorld: cellOfWorld, NCELL: NCELL,
    portsOn: portsOn, groundPorts: groundPorts,
    magMap: magMap, fieldAt: fieldAt, magRead: magRead, fieldLines: fieldLines, magLevel: magLevel,
    sounderLevel: sounderLevel, running: running, metOn: metOn, metSpan: metSpan, metSeasons: metSeasons, climateMap: climateMap,
    MET_FIELDS: MET_FIELDS, MET_SWATH: MET_SWATH, MET_RANGE: MET_RANGE,
    skyNow: skyNow, skyDirs: skyDirs, skyCell: skyCell, skyAhead: skyAhead,
    SKY_AHEAD: SKY_AHEAD, SKY_STEP: SKY_STEP, SKY_LAT: SKY_LAT, SKY_LON: SKY_LON,
    magContacts: magContacts, describeMag: describeMag, surfaceMap: surfaceMap, NT_PER: NT_PER, MAG_FLOOR_NT: MAG_FLOOR_NT,
    sourceField: sourceField, sweepContacts: sweepContacts, runSweep: runSweep, foundPort: foundPort,
    guildCredit: guildCredit, GUILD_PER: GUILD_PER, GUILD_MAX_PER_SALE: GUILD_MAX_PER_SALE,
    SWEEP_SECONDS: SWEEP_SECONDS, SWEEP_POWER: SWEEP_POWER, SWEEP_FLOOR: SWEEP_FLOOR,
    FIX_GOOD: FIX_GOOD, FIX_SPAN: FIX_SPAN, REF_KM: REF_KM,
    COVER_SHALLOW: COVER_SHALLOW, COVER_MID: COVER_MID, COVER_DEEP: COVER_DEEP,
    BAND_REACH: BAND_REACH, bandOf: bandOf, deepBodies: deepBodies, typeKey: typeKey
  };
  global.Survey = Survey;
  if (typeof module !== 'undefined' && module.exports) module.exports = Survey;
})(typeof window !== 'undefined' ? window : globalThis);
