/* galaxy.js — everywhere else.
 *
 * The whole reason this file is short is the decision made on day one: a
 * star system is a PURE FUNCTION OF ITS SEED. So a galaxy does not need to
 * store systems, or generate them ahead of time, or persist them between
 * sessions. It needs to store a name and a position for each star, and the
 * seed that will unfold into the rest whenever somebody actually goes
 * there. A hundred and fifty systems cost about four kilobytes and no
 * computation until you visit them, and the system you leave is bit-for-bit
 * the system you come back to a century later.
 *
 * The home star deliberately carries the game's own seed unchanged, so
 * index.html#kawartha still drops you into exactly the system it always
 * did — the galaxy grew around it rather than replacing it.
 *
 * SLIPSPACE, such as it is: a jump costs propellant out of the same tank
 * the manoeuvring drive uses, scaled by how much ship you are moving, and
 * it costs TIME. That second part is the interesting one. Because the
 * market is already a closed-form function of t, arriving three days later
 * means arriving to prices that have moved, freighters that have completed
 * runs, and the shortage you were flying toward possibly already relieved
 * by somebody closer. Nothing had to be added to the economy to make that
 * true; it falls out of having built it as a function of time.
 */
(function (global) {
  'use strict';

  var RNG = global.RNG || require('./rng.js');
  var Gen = global.Gen || require('./generate.js');
  var Slip = global.Slipspace || require('./slipspace.js');

  var LY = 1;                    // the galaxy works in light years throughout
  /* A THIRD BIGGER, AND THE RADIUS GOES WITH IT.
   *
   * Astra's rule for this project: when something is too small, add a third
   * and that is usually the right call. It was, and the reason it worked is
   * that it was applied to TWO numbers at once — this and the fuel tanks.
   *
   * The count and the radius move together so the density does not: 150/42
   * and 200/48.5 are both 0.027 stars per square light year, which is what
   * keeps a jump the same length of hop it always was. Growing the count
   * alone would have packed the cluster; growing the radius alone would
   * have stranded everyone.
   *
   * WHAT IT ACTUALLY BOUGHT, measured on seed kawartha: the longest hop
   * anyone can be FORCED to make — the loneliest star's distance to its
   * nearest neighbour, which is the number that decides whether a system is
   * reachable at all — falls from 11.85 ly to 9.00. More stars in a bigger
   * disc is not a longer walk; it is a shorter one, because the gaps fill
   * in faster than the edge moves out. A laden Mule could not reach ten
   * stars before this and can reach all of them after it. The span does
   * grow, 83 ly to 110, so crossing the whole cluster is a longer trip —
   * that part is the point. */
  /* AND AGAIN, 2026-10-24: 450 stars, with NO-MAN'S LAND between the
   * polities (Astra: "not every star system has anything in it but
   * hydrogen for fuel ... a kind of no-man's land in between polities;
   * this makes every game have its own expansion into new territory").
   * Same rule as before: the radius moves with the count so the density
   * does not, 48.5 x sqrt(450 / 200) = 72.75 ly, and a hop is the hop it
   * always was. The polities hold about CLAIMED_SHARE of it between them;
   * the rest is empty systems (see assignFactions). */
  var DEFAULT_STARS = 450;
  var CLUSTER_RADIUS = 72.75;    // ly
  var CLAIMED_SHARE = 0.45;      // of all stars, held by the empires and the powers inside them
  var CAPITAL0_NEAR_HOME_LY = 10; // the first capital is near home, so a career starts inside a polity
  var FRONTIER_OUTPOSTS = 2;     // Syndicate outposts squatting in no-man's land ...
  var OUTPOST_STARS = 4;         // ... of about this many systems each
  var MAX_HOP_LY = 8.8;          // no star further than this from its nearest neighbour
  var BORDER_GAP_LY = 4;         // no empire claims a star this close to another empire's
  var RIM_CAPITAL = 0.8;         // the other empires' capitals, this far out of the disc's reach
  /* THE DISC GOT THICKER (2026-11-13, Astra’s call: "very well with 18").
   *
   * It was 7 ly of half-height against a 72.75 ly radius — an aspect ratio
   * of about 10:1, which is a sheet of paper rather than a cluster. Every
   * star has always had a z and the chart threw it away, so nothing in the
   * game ever asked whether the third axis was worth having; the moment the
   * chart could be turned it was plain there was nothing out there to see.
   *
   * Swept over seven values. At 18 the cluster reads 4.1:1, two stars in
   * three have a genuinely three-dimensional nearest neighbour rather than
   * a flat-projection one, and the median jump is 36% longer — which is
   * the cost of the decision and the reason it is one.
   *
   * THIS REBUILDS THE GALAXY. Every seed grows a different arrangement of
   * stars, because the separation rejection and the max-hop nudge both read
   * positions, so old saves and fingerprints do not survive it. Astra
   * approved that explicitly before it was applied. */
  var CLUSTER_THICKNESS = 18;    // ly, half-height — a squashed disc, not a ball
  var MIN_SEPARATION = 1.1;      // ly; two stars closer than this are one star

  /* Jump economics.
   *
   * Propellant scales with distance AND with the mass being moved, which is
   * the point: the hold that slows your manoeuvring also shortens your
   * reach, so "can I afford this cargo" and "can I get there" are the same
   * question rather than two unrelated ones. A linear model rather than a
   * rocket equation, and unapologetically so — this is the one piece of
   * contrived technology in a game that is otherwise honest about physics,
   * and pretending to derive it would be worse than admitting it. */
  var FUEL_PER_LY_PER_TONNE = 0.016;   // tonnes of hydrogen
  var HOURS_PER_LY = 7;

  var STAR_PREFIX = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta',
                     'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi'];

  function build(rootSeed, opts) {
    opts = opts || {};
    var count = opts.count || DEFAULT_STARS;
    var radius = opts.radius || CLUSTER_RADIUS;
    /* Overridable so a tool can sweep the shape of the cluster without
     * editing the file and rebuilding (Claude outputs/fit-thickness.cjs).
     * Defaults to the constant, so nothing moves unless somebody asks. */
    var thickness = opts.thickness || CLUSTER_THICKNESS;
    var rng = new RNG('galaxy|' + rootSeed);

    var stars = [];
    var attempts = 0;

    /* The home star sits at the origin and keeps the game's own seed, so
     * the system you have been flying around is star zero of the cluster
     * rather than something new bolted on beside it. */
    stars.push(makeStar('s0', rootSeed, 0, 0, 0));

    while (stars.length < count && attempts < count * 60) {
      attempts++;
      /* Density falls off toward the edge — sqrt gives a uniform disc, and
       * raising the exponent crowds the middle, which is what makes a map
       * read as a cluster with an interior rather than a scatter plot. */
      var r = radius * Math.pow(rng.next(), 0.62);
      var th = rng.angle();
      var z = rng.gauss(0, thickness * 0.45);
      if (Math.abs(z) > thickness) z = rng.range(-thickness, thickness);
      var x = r * Math.cos(th), y = r * Math.sin(th);

      var tooClose = false;
      for (var i = 0; i < stars.length; i++) {
        if (distance3(stars[i], { x: x, y: y, z: z }) < MIN_SEPARATION) { tooClose = true; break; }
      }
      if (tooClose) continue;

      var id = 's' + stars.length;
      stars.push(makeStar(id, rootSeed + ':' + id, x, y, z));
    }

    /* NOBODY STRANDED (2026-10-24). At 450 stars the disc's thin rim left a
     * star 10.7 ly from its nearest neighbour, past a laden Mule's 9.7 ly
     * on a full tank. Any star further than MAX_HOP_LY from every other is
     * pulled in along the line to its nearest until it is MAX_HOP_LY away;
     * a few passes, since moving one can leave another the loneliest. */
    for (var pass = 0; pass < 4; pass++) {
      var moved = 0;
      for (var li = 1; li < stars.length; li++) {
        var near = null, nd = Infinity;
        for (var lj = 0; lj < stars.length; lj++) {
          if (lj === li) continue;
          var dd = distance3(stars[li], stars[lj]);
          if (dd < nd) { nd = dd; near = stars[lj]; }
        }
        if (!near || nd <= MAX_HOP_LY) continue;
        var k = MAX_HOP_LY / nd;
        stars[li].x = near.x + (stars[li].x - near.x) * k;
        stars[li].y = near.y + (stars[li].y - near.y) * k;
        stars[li].z = near.z + (stars[li].z - near.z) * k;
        moved++;
      }
      if (!moved) break;
    }

    /* Display names. The preview draws from the same 'star' substream the
     * full generator uses, so the name on the map is the name on the HUD
     * when you get there — they cannot drift apart, because there is only
     * one implementation. A Greek prefix disambiguates the handful of
     * collisions a twenty-syllable name generator inevitably produces. */
    var seen = {};
    for (var s = 0; s < stars.length; s++) nameStar(stars[s], seen);

    /* Territory. Its own named substream, keyed off rootSeed directly (not
     * forked from `rng` above) so adding it never consumes a draw that star
     * placement or naming was relying on — additive, not a rewrite, same
     * discipline as ports and underground bays. */
    var factions = assignFactions(rootSeed, stars);
    /* Its own substream again, run last and reading only what is already
     * decided, so adding restricted space moved no star and changed no
     * flag in any seed that predates it. */
    assignRestricted(rootSeed, stars, factions);
    /* And who is hiding what, on the same terms: last, its own substream,
     * reading only what is already decided (2026-11-10). */
    assignBlackSites(rootSeed, stars, factions);
    /* And who resents whom. Last, out of its own stream, reading nothing
     * but the roster — so it moved no border in any existing galaxy. */
    var rivals = assignRivalries(rootSeed, factions);
    /* And the stranger suns, after everything (2026-12-17): appended, out of
     * their own stream, so every star above keeps its place, its name, its
     * flag and its system. opts.noExotics builds the galaxy as it was. */
    if (!opts.noExotics) appendExotics(rootSeed, stars, radius, thickness, seen, factions);
    /* And the magnetars after them (2026-12-16, stellar.js): their own
     * stream, appended, so every stranger sun above is where 1.8.0 put it.
     * opts.noMagnetars builds the galaxy as 1.8.0 had it. */
    if (!opts.noExotics && !opts.noMagnetars) appendMagnetars(rootSeed, stars, radius, seen);

    var galaxy = {
      seed: rootSeed, stars: stars, radius: radius,
      byId: {}, home: stars[0], factions: factions, factionById: {},
      rivals: rivals
    };
    for (var k = 0; k < stars.length; k++) galaxy.byId[stars[k].id] = stars[k];
    for (var fi = 0; fi < factions.length; fi++) galaxy.factionById[factions[fi].id] = factions[fi];
    return galaxy;
  }

  /* --- rivalries between the empires --------------------------------------
   * Until ship-to-ship trade there was no such thing as an enemy: the
   * majors were peers who never noticed one another. Trade is where that
   * stops being true, because buying off a rival's hull in your space is
   * the one act that makes the question come up. Astra chose it: "a seeded
   * rivalry between the majors — trading with one's ships in the other's
   * space costs you there".
   *
   * MAJORS ONLY. A minor power or a Syndicate hold operates INSIDE an
   * empire (see `parentId`), so it inherits its empire's quarrels rather
   * than keeping its own — the trade code walks a minor up to its parent
   * before asking this table anything.
   *
   * Two majors are always rivals: with only two powers in the sky, two
   * that did not care about each other would make the whole mechanic a
   * coin that only ever lands on its edge. Three roll each pairing at even
   * odds, and then nobody is left without at least one enemy — an empire
   * that resents no one is the same dead branch from the other side.
   *
   * Stored symmetric, as `rivals[a][b] === rivals[b][a] === true`, so the
   * one question anyone asks is a double lookup with no ordering to get
   * wrong. */
  function assignRivalries(rootSeed, factions) {
    var rr = new RNG('galaxy-rivals|' + rootSeed);
    var majors = factions.filter(function (f) { return !f.outlaw && !f.parentId; });
    var rivals = {};
    for (var i = 0; i < majors.length; i++) rivals[majors[i].id] = {};
    function pair(a, b) { rivals[a.id][b.id] = true; rivals[b.id][a.id] = true; }

    if (majors.length === 2) {
      pair(majors[0], majors[1]);
      return rivals;
    }
    for (var a = 0; a < majors.length; a++) {
      for (var b = a + 1; b < majors.length; b++) {
        if (rr.chance(0.5)) pair(majors[a], majors[b]);
      }
    }
    for (var m = 0; m < majors.length; m++) {
      if (Object.keys(rivals[majors[m].id]).length) continue;
      var others = majors.filter(function (f) { return f !== majors[m]; });
      if (others.length) pair(majors[m], others[rr.int(0, others.length - 1)]);
    }
    return rivals;
  }

  /* The question the rest of the game asks. Unknown ids, a null galaxy, a
   * galaxy built before rivalries existed: all simply "no". */
  function rivalsOf(galaxy, a, b) {
    return !!(galaxy && galaxy.rivals && a && b && a !== b &&
              galaxy.rivals[a] && galaxy.rivals[a][b]);
  }

  /* The map's label for a star, from the same preview the system is built
   * from. A Greek prefix for the handful of collisions. */
  function nameStar(star, seen) {
    var pre = Gen.starPreview(star.seed);
    star.name = pre.name;
    star.cls = pre.cls;
    star.color = pre.color;
    star.luminosity = pre.luminosity;
    star.temp = pre.temp;
    /* What its spectrum says about the ground round it (generate.js
     * metallicityOf, survey.js metalFactor): readable from the chart. */
    star.metallicity = pre.metallicity;
    if (pre.exotic) { star.exotic = pre.exotic; star.exoticLabel = pre.exoticLabel; }
    if (Gen.stampVariant) Gen.stampVariant(star, pre);
    if (seen[pre.name] !== undefined) {
      star.name = STAR_PREFIX[seen[pre.name] % STAR_PREFIX.length] + ' ' + pre.name;
      seen[pre.name]++;
    } else {
      seen[pre.name] = 1;
    }
  }

  /* ---- THE MAGNETARS (2026-12-16; generate.js EXOTIC_KINDS.mag) ----------
   * MAGNETARS_PER_MAP of them, ids continuing the list, seeds tagged 'mag'
   * the way the stranger suns are tagged, so Gen.exoticKind knows one from
   * its seed alone.
   *
   * WHERE. Hung off a star nobody holds (the frontier, which starts 21+ ly
   * from home in every seed measured) at 2.5-5.5 ly, so each is a hop from
   * somewhere and never stranded (MAX_HOP_LY); never inside 1.5 x
   * MIN_SEPARATION of anything, and never outside the cluster's radius (a
   * frontier star near the rim would otherwise throw one off the map, and
   * the map, the long-range scan and galaxy.test all stop at the rim). The
   * anchor is never another exotic: a
   * magnetar beside a pulsar would be a remnant cluster nobody asked for.
   * Nobody holds one, and nothing claims one later: a magnetar is no
   * empire's. */
  var MAGNETARS_PER_MAP = 6, MAGNETAR_HOP = [2.5, 5.5];
  function appendMagnetars(rootSeed, stars, radius, seen) {
    var xr = new RNG('galaxy-magnetar|' + rootSeed);
    var frontier = stars.filter(function (st) {
      return !st.factionId && !st.restricted && !st.blackSite && !st.exotic && st.id !== 's0';
    });
    if (!frontier.length) return;
    for (var i = 0; i < MAGNETARS_PER_MAP; i++) {
      var placed = null;
      for (var tries = 0; tries < 60 && !placed; tries++) {
        var anchor = frontier[xr.int(0, frontier.length - 1)];
        var d = xr.range(MAGNETAR_HOP[0], MAGNETAR_HOP[1]);
        var th = xr.angle(), u = xr.range(-0.35, 0.35);
        var c = Math.sqrt(1 - u * u);
        var p = { x: anchor.x + d * c * Math.cos(th), y: anchor.y + d * c * Math.sin(th), z: anchor.z + d * u };
        var ok = Math.hypot(p.x, p.y) <= radius;
        for (var j = 0; ok && j < stars.length; j++) {
          if (distance3(stars[j], p) < MIN_SEPARATION * 1.5) { ok = false; break; }
        }
        if (ok) placed = p;
      }
      if (!placed) continue;
      var id = 's' + stars.length;
      var st = makeStar(id, Gen.exoticSeed(rootSeed + ':' + id, 'mag'), placed.x, placed.y, placed.z);
      nameStar(st, seen);
      stars.push(st);
    }
  }

  /* ---- THE STRANGER SUNS (2026-12-17; generate.js EXOTIC_KINDS) ----------
   * One for every EXOTIC_PER existing stars, placed by the same rule that
   * placed the rest (the same radial fall-off and thickness, MIN_SEPARATION
   * from everything), and never further than EXOTIC_REACH from a star that
   * was already there, so none is stranded and none needs the stranding
   * pass to pull it in - which would move it after its neighbours had been
   * measured against it.
   *
   * Who holds one: the empire holding the nearest existing star, if that is
   * within EXOTIC_CLAIM_LY and the star is not a pulsar. Nobody settles in
   * a neutron star's wind; plenty would dig there. Never restricted and
   * never a black site - those allocations were made before these existed
   * and are not reopened. */
  var EXOTIC_PER = 8;
  var EXOTIC_REACH = 7.5;        // ly, inside MAX_HOP_LY
  var EXOTIC_CLAIM_LY = 4.5;
  function appendExotics(rootSeed, stars, radius, thickness, seen, factions) {
    /* Only an EMPIRE takes one in. A minor power, a Syndicate hold or a
     * pirate band is a sized allocation (PIRATE_BAND_STARS and the rest),
     * made before these existed; the first build let a band inherit a
     * fourth system off its neighbour and broke its own cap (galaxy.test). */
    var major = {};
    (factions || []).forEach(function (f) { if (!f.outlaw && !f.parentId && !f.minor) major[f.id] = true; });
    var xr = new RNG('galaxy-exotic|' + rootSeed);
    var nOrig = stars.length;
    var want = Math.round(nOrig / EXOTIC_PER);
    var total = 0, kinds = Gen.EXOTIC_ORDER, share = Gen.EXOTIC_SHARE, k;
    for (k = 0; k < kinds.length; k++) total += share[kinds[k]];
    for (var n = 0; n < want; n++) {
      /* Kind first, then a place: every exotic takes its kind roll whether
       * or not a place is found, so one failed placement does not change
       * what every later one is. */
      var roll = xr.next() * total, kind = kinds[kinds.length - 1];
      for (k = 0; k < kinds.length; k++) { roll -= share[kinds[k]]; if (roll <= 0) { kind = kinds[k]; break; } }
      var placed = null;
      for (var tries = 0; tries < 80 && !placed; tries++) {
        var r = radius * Math.pow(xr.next(), 0.62);
        var th = xr.angle();
        var z = xr.gauss(0, thickness * 0.45);
        if (Math.abs(z) > thickness) z = xr.range(-thickness, thickness);
        var p = { x: r * Math.cos(th), y: r * Math.sin(th), z: z };
        var nd = Infinity, near = null, ok = true;
        for (var i = 0; i < stars.length; i++) {
          var d = distance3(stars[i], p);
          if (d < MIN_SEPARATION) { ok = false; break; }
          if (i < nOrig && d < nd) { nd = d; near = stars[i]; }
        }
        if (ok && nd <= EXOTIC_REACH) placed = { p: p, near: near, nd: nd };
      }
      if (!placed) continue;
      var id = 's' + stars.length;
      var st = makeStar(id, Gen.exoticSeed(rootSeed + ':' + id, kind), placed.p.x, placed.p.y, placed.p.z);
      if (kind !== 'ns' && placed.nd <= EXOTIC_CLAIM_LY && major[placed.near.factionId]) st.factionId = placed.near.factionId;
      nameStar(st, seen);
      stars.push(st);
    }
  }

  function makeStar(id, seed, x, y, z) {
    return { id: id, seed: seed, x: x, y: y, z: z, name: '', cls: '', color: '#ffffff', factionId: null };
  }

  function distance3(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /* --- territory ----------------------------------------------------------
   * Up to three factions actually hold ground; more may come later, but the
   * player asked for three and a fourth is easy to add (just raise the
   * count roll — nothing else here assumes exactly three).
   *
   * Ownership is a Voronoi split on capitals: whichever faction's capital a
   * star is nearest to, owns it. No border ever needs to be stored — it
   * falls out of a distance comparison every time anyone asks, so the same
   * seed always draws the same map and a query against any star is O(1)
   * against the capital list, not a lookup into some stored partition.
   *
   * Capitals are placed by farthest-point sampling (each new capital is the
   * star that maximises its distance to every capital already placed) so
   * three factions read as three separate REGIONS on the map rather than a
   * coin-flip scatter that happens to average out. */
  function assignFactions(rootSeed, stars) {
    var fr = new RNG('galaxy-factions|' + rootSeed);
    var count = fr.int(2, 3);   // "up to 3" per the brief

    /* The first capital stands near home (2026-10-24): with most of the
     * map unclaimed, a career that began in an empty system would begin
     * with no port to stand in. Same draw, from a smaller list. */
    var nearHome = stars.filter(function (st) { return distance3(st, stars[0]) <= CAPITAL0_NEAR_HOME_LY; });
    var capitals = [nearHome[fr.int(0, nearHome.length - 1)]];
    /* THE OTHERS, SPREAD ROUND THE DISC (2026-10-24). Farthest-point
     * sampling from a central first capital put both rim capitals on the
     * same flank on kawartha, leaving half the map one empty frontier
     * rather than open space BETWEEN the polities. So they stand out at
     * RIM_CAPITAL of the disc's reach, at evenly spaced bearings from a
     * random start: opposite each other when there are three empires. */
    var reach = 0, i;
    for (i = 0; i < stars.length; i++) reach = Math.max(reach, Math.sqrt(stars[i].x * stars[i].x + stars[i].y * stars[i].y));
    var th0 = fr.next() * 2 * Math.PI;
    for (var kc = 1; kc < count; kc++) {
      var th = th0 + (kc - 1) * 2 * Math.PI / (count - 1);
      var tx = Math.cos(th) * reach * RIM_CAPITAL, ty = Math.sin(th) * reach * RIM_CAPITAL;
      var best = null, bestD = Infinity;
      for (i = 0; i < stars.length; i++) {
        if (capitals.indexOf(stars[i]) >= 0) continue;
        var d = Math.hypot(stars[i].x - tx, stars[i].y - ty);
        if (d < bestD) { bestD = d; best = stars[i]; }
      }
      capitals.push(best);
    }

    var factions = [];
    for (var f = 0; f < count; f++) {
      factions.push({
        id: 'gf' + f,
        name: Gen.makeFactionName(fr) + ' ' + fr.pick(Gen.FACTION_STEM),
        color: Gen.FACTION_COLORS[f % Gen.FACTION_COLORS.length],
        capitalId: capitals[f].id,
        outlaw: false,
        /* Which authored mission chain this faction runs — arcs.js reads
         * this to pick a shape, a pure function of the galaxy seed like
         * everything else about the faction. Its own substream, so adding
         * it never perturbs the name/color/capital rolls above. */
        arcSeed: 'galaxy-arc|' + rootSeed + '|gf' + f
      });
    }

    /* A BALANCED Voronoi, not a plain one.
     *
     * The premise is that the majors split the galaxy roughly evenly —
     * they are peers, each with a navy. A plain nearest-capital split does
     * not deliver that and never did: farthest-point sampling puts the
     * capitals as far apart as possible, which says nothing about how many
     * stars end up nearer to each. Measured on seed `kawartha` the three
     * cells came out 67 / 30 / 11 stars — one power holding six times what
     * another did, which is not three peers, it is an empire and two
     * neighbours.
     *
     * So capacity is capped at an even share and the assignment is greedy
     * on distance: every (star, capital) pair is sorted nearest-first and
     * taken in that order, skipping any capital that is already full. A
     * star only loses its first choice when that faction is out of room,
     * and it then goes to its next-nearest rather than anywhere — so the
     * cells stay contiguous regions with slightly negotiated borders,
     * which is what a border between peers looks like.
     *
     * Capitals are pinned to their own faction first: a capital in
     * somebody else's territory would be absurd, and greedy assignment
     * alone does not guarantee otherwise. */
    /* NO-MAN'S LAND (2026-10-24). The cap is an even share of CLAIMED_SHARE
     * of the stars, not of all of them, and what the caps leave is nobody's:
     * each empire is the compact region round its capital, and the
     * stars between them are empty. */
    var cap = Math.ceil(Math.round(stars.length * CLAIMED_SHARE) / factions.length);
    var counts = {}, s2, f2;
    for (f2 = 0; f2 < factions.length; f2++) counts[factions[f2].id] = 0;
    for (s2 = 0; s2 < stars.length; s2++) stars[s2].factionId = null;
    for (f2 = 0; f2 < factions.length; f2++) {
      capitals[f2].factionId = factions[f2].id;
      counts[factions[f2].id]++;
    }

    var pairs = [];
    for (s2 = 0; s2 < stars.length; s2++) {
      if (stars[s2].factionId) continue;
      for (f2 = 0; f2 < factions.length; f2++) {
        pairs.push({ s: s2, f: f2, d: distance3(stars[s2], capitals[f2]) });
      }
    }
    pairs.sort(function (a, b) { return a.d - b.d; });
    /* AND NEVER BORDER TO BORDER (2026-10-24): a star within BORDER_GAP_LY
     * of another empire's is left to nobody, so between any two empires
     * there is always open space to cross. */
    var held = factions.map(function (fx, k) { return [capitals[k]]; });
    for (var pi = 0; pi < pairs.length; pi++) {
      var pr2 = pairs[pi];
      if (stars[pr2.s].factionId) continue;
      var fid = factions[pr2.f].id;
      if (counts[fid] >= cap) continue;
      var tooNear = false;
      for (var hf = 0; hf < held.length && !tooNear; hf++) {
        if (hf === pr2.f) continue;
        for (var hs = 0; hs < held[hf].length; hs++) {
          if (distance3(stars[pr2.s], held[hf][hs]) < BORDER_GAP_LY) { tooNear = true; break; }
        }
      }
      if (tooNear) continue;
      stars[pr2.s].factionId = fid;
      held[pr2.f].push(stars[pr2.s]);
      counts[fid]++;
    }
    /* What the caps shut out stays unclaimed: that is no-man's land. Home
     * is always somebody's (its capital is within CAPITAL0_NEAR_HOME_LY). */
    if (!stars[0].factionId) stars[0].factionId = factions[0].id;

    /* The majors are done and their draws are untouched above this line.
     * Everything that follows claims ground BACK off them, out of its own
     * stream, so a galaxy generated before pockets existed still lays its
     * three capitals in exactly the same places. */
    return factions.concat(assignPockets(rootSeed, stars, capitals));
  }

  /* --- the powers that are not majors -------------------------------------
   * Two things live here, and they are the same mechanism with different
   * numbers: a PIRATE hold and a MINOR power are both a pocket of stars
   * claimed off a major's Voronoi cell.
   *
   * The majors split the galaxy roughly evenly because they are the ones
   * with navies. What that model was missing is that an even split of a
   * cluster 84 light years across leaves an enormous amount of ground
   * nobody is actually standing on. Pirates hold some of it, and so do the
   * smaller polities that never grew a capital worth the name.
   *
   * WHY POCKETS AND NOT A CRIME ROLL. The obvious construction is to
   * generate every system, look at its crimeScore, and call the lawless
   * ones pirate space. Two things are wrong with it. It costs 150 full
   * system generations to draw the map, which is exactly the cost galaxy.js
   * exists to avoid — a star is a name, a position and a seed until someone
   * flies there. And crime is rolled per system independently, so the
   * result is SCATTER: a lawless system next door to a technocracy next
   * door to another lawless one, which reads as noise rather than as
   * territory. The same objection the capitals' farthest-point sampling
   * already answers for the majors.
   *
   * So the causality runs the other way, which is also the better story:
   * the pirates hold this pocket, THEREFORE it is lawless. generate.js
   * reads the ownership and biases the government roll toward anarchy,
   * rather than the ownership being read off a government that was rolled
   * blind. One decision, made where territory is decided.
   *
   * Seeds are drawn from the stars FARTHEST from any capital — a syndicate
   * sets up where the nearest fleet is three weeks away — and spread apart
   * from each other by the same farthest-point sampling the capitals use,
   * so three holds are three regions and not one lumpy one. Each hold then
   * claims its nearest unclaimed neighbours, which is what makes a pocket
   * contiguous. */
  /* SYNDICATE_*, not PIRATE_* (2026-10-31): the Syndicate is the mafia, and
   * the pirates are its disposable muscle (Astra, 2026-09-24), bands of
   * their own below. The id stays the literal 'outlaw'. */
  var SYNDICATE_HOLDS = 3;
  var SYNDICATE_SHARE = 0.17;
  /* PIRATE BANDS (2026-10-31). Small, violent, low-corruption: a few
   * systems each, no ban, no racket, leaning to anarchy. They answer to the
   * Syndicate (parentId 'outlaw'), and sit in the empire round them
   * (empireId) for whose navy hunts them. */
  var PIRATE_BANDS = 3;
  var PIRATE_BAND_STARS = 3;
  var BAND_STEM = ['Raiders', 'Reavers', 'Corsairs', 'Free Company', 'Blades', 'Wolves'];
  var BAND_COLORS = ['#e8574a', '#d9733b', '#c94a6a'];    // of all stars — measured, see below
  var MINOR_POWERS = 3;
  var MINOR_SHARE  = 0.10;

  function assignPockets(rootSeed, stars, capitals) {
    var pr = new RNG('galaxy-powers|' + rootSeed);
    var i, j;

    /* Distance to the nearest major capital, which is the one number both
     * kinds of pocket are chosen by. */
    var dcap = [];
    for (i = 0; i < stars.length; i++) {
      var d = Infinity;
      for (j = 0; j < capitals.length; j++) d = Math.min(d, distance3(stars[i], capitals[j]));
      dcap.push(d);
    }
    var capitalIds = {};
    for (j = 0; j < capitals.length; j++) capitalIds[capitals[j].id] = true;

    var claimed = {};                       // starId -> owning pocket faction id
    for (j = 0; j < capitals.length; j++) claimed[capitals[j].id] = 'capital';

    /* Stars ranked by how far out they are, so a band can be taken off
     * either end without sorting twice. */
    var byRemote = stars.map(function (st, k) { return { st: st, d: dcap[k] }; })
                        .sort(function (a, b) { return b.d - a.d; });

    function seedPocket(pool, seeds, count) {
      /* Farthest-point sampling among the candidates, first one drawn. */
      if (!pool.length) return;
      seeds.push(pool[pr.int(0, pool.length - 1)]);
      while (seeds.length < count && seeds.length < pool.length) {
        var best = null, bestD = -1;
        for (var a = 0; a < pool.length; a++) {
          if (seeds.indexOf(pool[a]) >= 0) continue;
          var near = Infinity;
          for (var b = 0; b < seeds.length; b++) {
            near = Math.min(near, distance3(pool[a], seeds[b]));
          }
          if (near > bestD) { bestD = near; best = pool[a]; }
        }
        if (!best) break;
        seeds.push(best);
      }
    }

    /* Claim the nearest unclaimed stars to a seed, seed included. This is
     * what makes a hold a REGION: growth is by proximity, so a pocket is
     * always connected and always convex-ish, whatever the local density.
     * `frontier` (2026-10-24): a pocket inside an empire takes only that
     * kind of star - somebody's - and a frontier outpost only nobody's. */
    function grow(seed, want, id, frontier) {
      var order = stars.slice().sort(function (a, b) {
        return distance3(a, seed) - distance3(b, seed);
      });
      var got = 0, from = {};
      for (var k = 0; k < order.length && got < want; k++) {
        if (claimed[order[k].id]) continue;
        if (!!frontier !== !order[k].factionId) continue;
        /* WHOSE SPACE THIS WAS, and it is free to know. The majors' greedy
         * pass runs first and leaves no star unassigned, so every star a
         * pocket takes is already somebody's, and the previous owner is
         * sitting right here one line before it is overwritten.
         *
         * That answers the question the model could not previously answer:
         * a pocket is not a fourth empire standing beside the three, it is
         * a power operating INSIDE one of them. Tallied rather than read
         * off the seed star alone, because a pocket that straddles a border
         * belongs to whichever side most of it is on. */
        var was = order[k].factionId;
        if (was && was !== id) from[was] = (from[was] || 0) + 1;
        claimed[order[k].id] = id;
        order[k].factionId = id;
        got++;
      }
      var parent = null, bestN = 0;
      for (var f in from) if (from[f] > bestN) { bestN = from[f]; parent = f; }
      return { got: got, parent: parent };
    }

    var powers = [];

    /* --- pirates: one faction, several holds ----------------------------
     * ONE syndicate, not three gangs. They are described as closer to a
     * mafia than to a mob — they keep bases, they run territory, and they
     * trade with the factions whose law they are outside of. That is a
     * single organisation with several strongholds, so all three pockets
     * fly the same flag and a standing you burn in one is burnt in all.
     *
     * The id stays the literal string 'outlaw' that generate.js has
     * reserved for pirates since before any of this existed, so every
     * `faction === 'outlaw'` test in combat, traffic and the HUD keeps
     * working and simply starts resolving to a named power. */
    /* Inside an empire, its far reaches (2026-10-24: the remote third of
     * what is CLAIMED - the unclaimed stars are further out still, and the
     * Syndicate's frontier outposts go there, below). */
    var owned = byRemote.filter(function (r) { return !!r.st.factionId; });
    var nClaimed = owned.length;
    var remoteThird = owned.slice(0, Math.max(SYNDICATE_HOLDS, Math.floor(nClaimed / 3)))
                              .map(function (r) { return r.st; })
                              .filter(function (st) { return !capitalIds[st.id]; });
    var pirateSeeds = [];
    seedPocket(remoteThird, pirateSeeds, SYNDICATE_HOLDS);
    var pirate = {
      id: 'outlaw',
      /* Two-syllable name like the empires (Astra, 2026-10-14); the title
       * keeps its length, because "Syndicate" says what kind of power this
       * is. makeFactionName spends the same draws, so nothing after moves. */
      name: Gen.makeFactionName(pr) + ' ' + pr.pick(Gen.PIRATE_STEM),
      color: '#ff7a6b',
      outlaw: true,
      /* Pirates ban radioactive waste in their own space and dump it in
       * everyone else's. The flag is here rather than inferred from
       * `outlaw` so that a minor power could adopt the same policy later
       * without having to become a criminal to do it. */
      wasteBan: true,
      holdIds: pirateSeeds.map(function (st) { return st.id; })
    };
    var pirateWant = Math.round(nClaimed * SYNDICATE_SHARE);   // shares of claimed space since 2026-10-24
    /* One parent per HOLD, aligned with holdIds, plus the dominant one on
     * the faction itself. A syndicate with three strongholds may well be
     * embedded in more than one empire at once, and which empire a given
     * hold sits inside is the interesting question — it decides whose law
     * is nominally being flouted there and whose officials are the ones
     * being bought. */
    var holdTally = {};
    pirate.holdParents = [];
    for (i = 0; i < pirateSeeds.length; i++) {
      var pgrew = grow(pirateSeeds[i], Math.ceil(pirateWant / pirateSeeds.length), 'outlaw');
      pirate.holdParents.push(pgrew.parent);
      if (pgrew.parent) holdTally[pgrew.parent] = (holdTally[pgrew.parent] || 0) + pgrew.got;
    }
    pirate.parentId = null;
    var bestHold = 0;
    for (var hp in holdTally) {
      if (holdTally[hp] > bestHold) { bestHold = holdTally[hp]; pirate.parentId = hp; }
    }
    if (pirateSeeds.length) powers.push(pirate);

    /* --- pirate bands: the Syndicate's muscle (2026-10-31) --------------
     * In the far reaches still unclaimed after the Syndicate's holds, by
     * the same farthest-point sampling, each a few systems. Their own RNG
     * stream, so the minor powers below draw exactly what they did. */
    if (pirateSeeds.length) {
      var br = new RNG('galaxy-bands|' + rootSeed);
      var bandPool = remoteThird.filter(function (st) { return !claimed[st.id]; });
      var bandSeeds = [];
      if (bandPool.length) {
        bandSeeds.push(bandPool[br.int(0, bandPool.length - 1)]);
        while (bandSeeds.length < PIRATE_BANDS && bandSeeds.length < bandPool.length) {
          var bBest = null, bBestD = -1;
          for (var ba = 0; ba < bandPool.length; ba++) {
            if (bandSeeds.indexOf(bandPool[ba]) >= 0) continue;
            var bNear = Infinity;
            for (var bb = 0; bb < bandSeeds.length; bb++) bNear = Math.min(bNear, distance3(bandPool[ba], bandSeeds[bb]));
            if (bNear > bBestD) { bBestD = bNear; bBest = bandPool[ba]; }
          }
          if (!bBest) break;
          bandSeeds.push(bBest);
        }
      }
      for (i = 0; i < bandSeeds.length; i++) {
        var band = {
          id: 'pb' + i,
          name: 'The ' + Gen.makeFactionName(br) + ' ' + br.pick(BAND_STEM),
          color: BAND_COLORS[i % BAND_COLORS.length],
          outlaw: true,
          pirate: true,
          wasteBan: false,
          capitalId: bandSeeds[i].id,
          parentId: 'outlaw'
        };
        var bgrew = grow(bandSeeds[i], PIRATE_BAND_STARS, band.id);
        if (bgrew.got > 0) {
          band.empireId = bgrew.parent;
          powers.push(band);
        }
      }
    }

    /* --- minor powers ---------------------------------------------------
     * Small polities with a flag and no fleet. They sit in the middle
     * band — not the core, where a major would simply have absorbed them,
     * and not the deep frontier, which is where the pirates already are.
     * They are ordinary factions in every respect the rest of the game
     * cares about; `minor` is a display fact, not a rule. */
    var lo = Math.floor(nClaimed * 0.30), hi = Math.floor(nClaimed * 0.85);
    var midBand = owned.slice(lo, hi).map(function (r) { return r.st; })
                          .filter(function (st) { return !claimed[st.id]; });
    var minorSeeds = [];
    seedPocket(midBand, minorSeeds, MINOR_POWERS);
    var minorWant = Math.round(nClaimed * MINOR_SHARE);
    for (i = 0; i < minorSeeds.length; i++) {
      var mf = {
        id: 'gm' + i,
        name: Gen.makeFactionName(pr) + ' ' + pr.pick(Gen.MINOR_STEM),
        color: Gen.FACTION_COLORS[(capitals.length + i) % Gen.FACTION_COLORS.length],
        capitalId: minorSeeds[i].id,
        outlaw: false,
        minor: true,
        wasteBan: false,
        arcSeed: 'galaxy-arc|' + rootSeed + '|gm' + i
      };
      var mgrew = grow(minorSeeds[i], Math.ceil(minorWant / minorSeeds.length), mf.id);
      if (mgrew.got > 0) {
        /* The empire this broker operates inside. A local manager holds
         * their systems for somebody, and this is who. */
        mf.parentId = mgrew.parent;
        powers.push(mf);
      }
    }

    /* --- the Syndicate's frontier outposts (2026-10-24) -----------------
     * Astra chose "both": holds inside the empires, as above, and outposts
     * squatting in no-man's land, where no navy reaches at all. Seeded
     * across the unclaimed stars by the same farthest-point sampling, each
     * a few systems. They are holds of the one Syndicate (holdIds), with
     * no empire round them (a null holdParent). */
    if (pirateSeeds.length) {
      var open = stars.filter(function (st) { return !st.factionId && !claimed[st.id]; });
      var outSeeds = [];
      seedPocket(open, outSeeds, FRONTIER_OUTPOSTS);
      for (i = 0; i < outSeeds.length; i++) {
        var og = grow(outSeeds[i], OUTPOST_STARS, 'outlaw', true);
        if (!og.got) continue;
        pirate.holdIds.push(outSeeds[i].id);
        pirate.holdParents.push(null);
        pirate.frontierHolds = (pirate.frontierHolds || 0) + 1;
      }
    }

    return powers;
  }

  /* Does this star's owner ban radioactive waste? Asked by the jump
   * planner before you commit, by the star chart so it can mark the
   * system, and by the arrival check that levies the fine. One function so
   * the warning and the penalty can never disagree about where the line
   * is. */
  function wasteBanned(galaxy, star) {
    if (!galaxy || !star) return false;
    var f = galaxy.factionById[star.factionId];
    return !!(f && f.wasteBan);
  }

  /* ---- the systems you are not allowed into ------------------------------
   * Astra: "There should be restricted systems which are only able to be
   * visited by ships which are carrying a special transponder. Penal
   * colonies and manufacturing hubs for warships would qualify."
   *
   * Both kinds are the same rule and deliberately different places, because
   * what a power puts behind a checkpoint says what it is worried about:
   *
   *   A PENAL COLONY goes as far from its capital as the flag reaches. You
   *   do not build a prison in the middle of your own core, and the whole
   *   point of one is that getting out of it is a journey.
   *
   *   A WARSHIP YARD goes as deep INSIDE as the flag reaches. It is the
   *   thing a power least wants reached, so it sits behind everything else
   *   it has, in the system it holds hardest.
   *
   * One of each per major power, which keeps them rare — a handful of
   * systems in two hundred — and keeps them meaningful: every restricted
   * system belongs to somebody, so being turned away from one tells you
   * whose door you were at.
   *
   * No capital is ever restricted. A power's own seat has to be somewhere
   * a trader can go, or the flag means nothing to anyone who is not
   * already inside it.
   *
   * Pockets are skipped entirely. A syndicate hold is not restricted space,
   * it is lawless space — those are opposite problems and the game already
   * has the second one. */
  var HOME_CLEAR_LY = 14;          // no checkpoints in the first few hops

  function assignRestricted(rootSeed, stars, factions) {
    var rr = new RNG('galaxy-restricted|' + rootSeed);
    var byFac = {};
    var i;
    for (i = 0; i < stars.length; i++) {
      stars[i].restricted = null;
      var fid = stars[i].factionId;
      if (!fid) continue;
      (byFac[fid] = byFac[fid] || []).push(stars[i]);
    }

    for (var f = 0; f < factions.length; f++) {
      var fac = factions[f];
      if (fac.outlaw || fac.minor) continue;
      var owned = byFac[fac.id] || [];
      if (owned.length < 4) continue;                 // too small to hide anything in
      var capital = null;
      for (i = 0; i < stars.length; i++) if (stars[i].id === fac.capitalId) capital = stars[i];
      if (!capital) continue;

      /* AND NEVER ON THE DOORSTEP. The first galaxy built with this had
       * kawartha's nearest neighbour - 4 ly out, the obvious first jump of
       * a brand-new career - turned into a penal colony, so the opening
       * move of the game was a door that will not open and a fitting you
       * cannot afford. Rare and remote is the whole idea; rare and in the
       * way is a wall across the tutorial. */
      var ranked = owned.filter(function (st) {
        return st.id !== fac.capitalId &&
               distance3(st, stars[0]) > HOME_CLEAR_LY;
      }).sort(function (a, b) {
        return distance3(b, capital) - distance3(a, capital);
      });
      if (!ranked.length) continue;

      /* The furthest few, and the nearest few, drawn from rather than taken
       * flat — so two galaxies from different seeds do not put the prison
       * on the same rung of the same ladder every time. */
      var band = Math.max(1, Math.min(3, Math.floor(ranked.length / 6)));
      var penal = ranked[rr.int(0, band - 1)];
      penal.restricted = { kind: 'penal', label: 'Penal colony', faction: fac.id };

      var inner = ranked.slice(ranked.length - band);
      var yard = inner[rr.int(0, inner.length - 1)];
      if (yard && yard !== penal) {
        yard.restricted = { kind: 'yard', label: 'Warship yard', faction: fac.id };
      }
    }
  }

  /* ---- WHO HIDES WHAT, AND HOW MANY (2026-11-10) ------------------------
   *
   * Astra: "There shouldn't be more than maybe five or ten black sites per
   * organization per empire, and a few of them shouldn't even be generated
   * until you're supposed to be looking for them."
   *
   * THE BUDGET IS THE GALAXY'S, NOT THE SYSTEM'S. The first version rolled
   * a chance per system, which is the wrong shape for a cap: over four
   * hundred stars an independent roll gives you however many it gives you,
   * and "no more than five or ten per organization per empire" is a
   * sentence about the whole map. So the allocation happens here, where the
   * roster and every star are in one place, exactly as the penal colonies
   * and warship yards are allocated - and generate.js stops deciding
   * anything and just builds what it is handed.
   *
   * THREE ORGANIZATIONS: a fleet keeps listening posts, an industrial power
   * keeps works it does not put on paper, and the Syndicate keeps caches.
   * Each empire gets a few of each; the Syndicate's are spread across the
   * bands' own space rather than any one empire's.
   *
   * AND A FEW ARE LATENT. `gated` sites are allocated here and deliberately
   * NOT built until a career has reason to look for them (generate.js reads
   * opts.reveal). The galaxy is still the same galaxy for the same seed -
   * where they are and what they are is fixed at build time - but they do
   * not exist in the world until something points you at them.
   *
   * Last, out of its own substream, reading only what is already decided:
   * no star moved and no flag changed in any seed that predates it. */
  var SITE_PER_ORG_LO = 3, SITE_PER_ORG_HI = 6;   // per organization, per empire
  var SITE_CACHE_LO = 5, SITE_CACHE_HI = 9;       // the Syndicate's, galaxy-wide
  var SITE_GATED_SHARE = 0.25;                    // held back until you are sent
  var SITE_SPACING_LY = 5.0;                      // no two in each other's pockets

  function assignBlackSites(rootSeed, stars, factions) {
    var br = new RNG('galaxy-blacksites|' + rootSeed);
    var i;
    for (i = 0; i < stars.length; i++) stars[i].blackSite = null;

    var byFac = {};
    for (i = 0; i < stars.length; i++) {
      var fid = stars[i].factionId;
      if (!fid) continue;                          // an unclaimed star keeps nothing
      (byFac[fid] = byFac[fid] || []).push(stars[i]);
    }
    var taken = [];
    function tooClose(st) {
      for (var k = 0; k < taken.length; k++) {
        if (distance3(st, taken[k]) < SITE_SPACING_LY) return true;
      }
      return false;
    }
    /* One site on a star, never two, and never on the doorstep of home:
     * the first jump of a new career is not where a secret base belongs,
     * for the same reason assignRestricted keeps the prison out of it. */
    function eligible(st) {
      return !st.blackSite && distance3(st, stars[0]) > HOME_CLEAR_LY;
    }
    function place(st, kind, fid, gated) {
      st.blackSite = { id: 'bs-' + st.id, kind: kind, faction: fid, gated: !!gated };
      taken.push(st);
    }

    /* The empires. A fleet's ears and an industry's quiet works, in that
     * faction's own space, as far from its capital as the roster allows -
     * the far edge of your own territory is where you put the thing you do
     * not want your own people tripping over. */
    for (var f = 0; f < factions.length; f++) {
      var fac = factions[f];
      if (fac.outlaw || fac.minor) continue;
      var owned = byFac[fac.id] || [];
      if (owned.length < 4) continue;
      var capital = null;
      for (i = 0; i < stars.length; i++) if (stars[i].id === fac.capitalId) capital = stars[i];
      var ranked = owned.filter(eligible).sort(function (a, b) {
        return distance3(b, capital || stars[0]) - distance3(a, capital || stars[0]);
      });
      /* A restricted star is the certainty: a warship yard IS the hidden
       * thing, so it takes the first listening post rather than competing
       * for one. */
      var kinds = ['listening', 'works'];
      for (var ki = 0; ki < kinds.length; ki++) {
        var want = br.int(SITE_PER_ORG_LO, SITE_PER_ORG_HI);
        var placed = 0;
        if (kinds[ki] === 'listening') {
          for (i = 0; i < owned.length && placed < want; i++) {
            if (owned[i].restricted && eligible(owned[i])) {
              place(owned[i], 'listening', fac.id, false);
              placed++;
            }
          }
        }
        /* The rest off the far end of the faction's own space, skipping
         * anything already spoken for or too near a site already placed. */
        for (i = 0; i < ranked.length && placed < want; i++) {
          if (!eligible(ranked[i]) || tooClose(ranked[i])) continue;
          place(ranked[i], kinds[ki], fac.id, br.next() < SITE_GATED_SHARE);
          placed++;
        }
      }
    }

    /* The Syndicate's, one organization across the whole map rather than
     * one per empire: the bands' own space first, then the frontier, which
     * is where a hole in the dark is worth keeping. */
    var synWant = br.int(SITE_CACHE_LO, SITE_CACHE_HI);
    var synPool = [];
    for (i = 0; i < stars.length; i++) {
      var st = stars[i];
      if (!eligible(st)) continue;
      var fac2 = null;
      for (var g = 0; g < factions.length; g++) if (factions[g].id === st.factionId) fac2 = factions[g];
      if (fac2 && fac2.outlaw) synPool.push({ st: st, rank: 0 });
      else if (fac2 && fac2.minor) synPool.push({ st: st, rank: 1 });
      else if (fac2) synPool.push({ st: st, rank: 2 });
      /* Not an unclaimed star: "no port, no market, no law" is what an
       * unclaimed star MEANS, and a berth there would be a port. */
    }
    synPool.sort(function (a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return distance3(b.st, stars[0]) - distance3(a.st, stars[0]);
    });
    var synPlaced = 0;
    for (i = 0; i < synPool.length && synPlaced < synWant; i++) {
      if (!eligible(synPool[i].st) || tooClose(synPool[i].st)) continue;
      place(synPool[i].st, 'cache', 'outlaw', br.next() < SITE_GATED_SHARE);
      synPlaced++;
    }
  }

  /* Is this star behind a checkpoint, and does this ship answer it? Two
   * questions, one function, because the chart asks the first to draw the
   * marker and the jump planner asks the second to refuse the course — and
   * a version of each in two files is a bar that says one thing and does
   * another. */
  function restrictionOf(star) {
    return (star && star.restricted) || null;
  }

  function barredFrom(star, ship) {
    if (!restrictionOf(star)) return false;
    var C = global.Combat;
    /* AND WHETHER THE PAPERWORK PASSES HERE, which is not the same question
     * as whether you are carrying any. A forged transponder answers the
     * challenge at most stars and not at all of them, and which is which is
     * a fact about the star rather than a roll — so this can be asked by
     * the chart before you commit and by the jump planner at the moment you
     * do, and the two cannot disagree. */
    if (C && C.transponderPasses) return !C.transponderPasses(ship, star);
    return !(C && C.hasTransponder && C.hasTransponder(ship));
  }

  /* ---- how firmly a power holds a star ----------------------------------
   * Astra, of the chart: "The color should be more saturated the more
   * control that faction has in each system."
   *
   * Control is not stored anywhere, because it is not a decision anybody
   * made — it is a reading of the assignment that already happened, and
   * deriving it keeps it honest: a border that moves moves the shading with
   * it. Two terms, both of which already exist implicitly in the greedy
   * Voronoi above:
   *
   *   REACH   how deep inside this power's own sprawl the star sits,
   *           measured against that power's mean distance from its own
   *           capital rather than against a fixed number of light years. A
   *           tight three-system pocket is therefore fully in control of
   *           its three systems, and a sprawling major is thin at its edge.
   *
   *   MARGIN  how much nearer this capital is than the next power's. Two
   *           capitals equidistant is the definition of a contested star,
   *           and it is exactly the case where the greedy pass had to make
   *           a choice it could have made the other way.
   *
   * A hold is its own case and deliberately reads high: nobody is
   * contesting a pirate hold from a capital, and the thing that makes it
   * dangerous is precisely that the Syndicate's writ runs unopposed there.
   *
   * Cached on the star. The galaxy is immutable once built and this is a
   * pure function of it, so the first frame of the chart pays for it once. */
  function factionSpread(galaxy, fac) {
    if (fac._spread !== undefined) return fac._spread;
    var capital = galaxy.byId[fac.capitalId];
    var owned = galaxy.stars.filter(function (s) { return s.factionId === fac.id; });
    var sum = 0;
    for (var i = 0; i < owned.length; i++) sum += distance3(owned[i], capital);
    fac._spread = owned.length ? Math.max(1, sum / owned.length) : 1;
    return fac._spread;
  }

  function control(galaxy, star) {
    if (!galaxy || !star) return 0;
    if (star._control !== undefined) return star._control;
    var fac = galaxy.factionById[star.factionId];
    if (!fac) { star._control = 0; return 0; }
    var capital = galaxy.byId[fac.capitalId];
    if (!capital) { star._control = 0.5; return 0.5; }

    var d1 = distance3(star, capital);
    var reach = 1 - d1 / (factionSpread(galaxy, fac) * 2);
    if (reach < 0) reach = 0; else if (reach > 1) reach = 1;

    var d2 = Infinity;
    for (var i = 0; i < galaxy.factions.length; i++) {
      var other = galaxy.factions[i];
      if (other.id === fac.id) continue;
      var oc = galaxy.byId[other.capitalId];
      if (!oc) continue;
      var d = distance3(star, oc);
      if (d < d2) d2 = d;
    }
    var margin = (d2 === Infinity) ? 1 : (d2 - d1) / Math.max(1e-6, d2 + d1) * 2.2;
    if (margin < 0) margin = 0; else if (margin > 1) margin = 1;

    var ctl = 0.18 + 0.44 * reach + 0.38 * margin;
    if (fac.outlaw) ctl = Math.max(ctl, 0.78);     // unopposed, which is the problem
    if (star.id === fac.capitalId) ctl = 1;
    star._control = ctl > 1 ? 1 : ctl;
    return star._control;
  }

  /* ---- what you know, and what it costs to find out ----------------------
   * Astra: "The map is meant to pull its faction data when you jump into a
   * new system, so you are building the map yourself with every new system
   * you enter. The data for neighboring systems should be purchaseable from
   * starports and planetside ports as well."
   *
   * So there are two kinds of knowing and they are deliberately different
   * sizes. VISITING a system surveys it — who lives there, what they run,
   * what the ports deal in — and that has always been G.visited. CHARTING
   * one is the smaller fact: whose flag flies over it, which is what the
   * territory on the chart is drawn from. You chart a system by arriving in
   * it, and you can buy the charting of the systems AROUND a port without
   * ever going to them.
   *
   * The radius is in light years around the port's own star rather than a
   * count of systems, because that is the thing a chart seller actually
   * has: the local sheet. The price is per star and rises with the radius
   * asked for, so the far corners of a big purchase cost more than the
   * neighbours do — and stars you already know are free, which means
   * buying the same sheet twice is not possible rather than merely unwise.
   */
  var CHART_RADIUS_LY = 8;
  var CHART_BASE_COST = 85;             // cr per star at the port's own doorstep
  var CHART_PER_LY = 26;                // and this much more per light year out

  function chartOffer(galaxy, here, known, radiusLy) {
    var r = radiusLy || CHART_RADIUS_LY;
    var out = { stars: [], cost: 0, radius: r };
    if (!galaxy || !here) return out;
    for (var i = 0; i < galaxy.stars.length; i++) {
      var s = galaxy.stars[i];
      if (s.id === here.id) continue;
      if (known && known[s.id]) continue;
      var d = distance3(s, here);
      if (d > r) continue;
      out.stars.push(s);
      out.cost += CHART_BASE_COST + CHART_PER_LY * d;
    }
    out.cost = Math.round(out.cost);
    return out;
  }

  /* ---- jumps ----------------------------------------------------------- */

  function shipAllUpMass(ship) {
    var cargo = 0;
    for (var k in ship.cargo) cargo += ship.cargo[k];
    return ship.dryMass + ship.fuel + (ship.milFuel || 0) + (ship.thrusterFuel || 0) + cargo;
  }

  /* A civil slipspace drive's class carries a tonne of hydrogen further
   * (Slip.rangeFactor, 2026-11-09); a bare hull's factor is 1. */
  function jumpFuel(ship, lightYears) {
    var k = (Slip && Slip.rangeFactor && !Slip.milRunning(ship)) ? Slip.rangeFactor(ship) : 1;
    return lightYears * FUEL_PER_LY_PER_TONNE * shipAllUpMass(ship) / k;
  }

  /* Transit time used to be flat: seven hours per light year, whoever you
   * were and whatever you were carrying. It is now a function of all-up mass
   * (see slipspace.js), which is what makes it possible to catch anybody —
   * you cannot overhaul a freighter if the corridor moves everyone at the
   * same speed.
   *
   * The calibration is chosen so a FULLY LADEN reference hull still takes
   * 6.97 h/ly. Every jump the game has ever made is the jump it always was;
   * what is new is that unloading buys you time as well as acceleration.
   *
   * The ship argument is optional and the flat rate is the fallback, so old
   * callers (and the existing galaxy tests, which quote a bare distance to
   * age a market) keep answering exactly what they answered before. */
  function jumpSeconds(lightYears, ship) {
    if (!ship) return lightYears * HOURS_PER_LY * 3600;
    return Math.max(0, lightYears) *
           Slip.hoursPerLyFor(Slip.allUpMass(ship), ship) * 3600;
  }

  /* How far could this ship jump right now? Note that spending fuel makes
   * the ship lighter, so the true reachable distance is slightly further
   * than a fixed-mass reading suggests; we quote the conservative number,
   * because a range readout that promises more than it delivers is the one
   * kind of lie a navigation instrument must never tell. */
  function maxRange(ship) {
    var m = shipAllUpMass(ship);
    if (m <= 0) return 0;
    /* A ship running hot is limited by the slugs in its hold, not by the
     * hydrogen it is no longer burning. Quoting the tank here would draw a
     * jump circle the drive cannot actually reach. */
    /* Out of the milfuel TANK (2026-11-09), not the hold: what is in the
     * hold is cargo until it is put in the tank. */
    var k = Slip.rangeFactor ? Slip.rangeFactor(ship) : 1;
    if (Slip.milRunning(ship)) {
      var slugs = Slip.milFuelOf ? Slip.milFuelOf(ship) : 0;
      return slugs * k / (Slip.MIL_FUEL_PER_LY_PER_TONNE * m);
    }
    return ship.fuel * k / (FUEL_PER_LY_PER_TONNE * m);
  }

  function reachable(galaxy, fromStar, ship) {
    var range = maxRange(ship);
    var out = [];
    for (var i = 0; i < galaxy.stars.length; i++) {
      var s = galaxy.stars[i];
      if (s === fromStar) continue;
      var d = distance3(fromStar, s);
      if (d <= range) out.push({ star: s, distance: d });
    }
    out.sort(function (a, b) { return a.distance - b.distance; });
    return out;
  }

  /* Everything the map needs to say about one candidate destination. */
  function jumpPlan(galaxy, fromStar, toStar, ship) {
    var d = distance3(fromStar, toStar);
    var fuel = jumpFuel(ship, d);
    /* Running a military drive changes what the corridor costs in three
     * ways at once — half the time, slugs instead of hydrogen, and waste
     * bred into the hold — and the plan has to quote all three, because
     * every one of them is something the pilot decides on BEFORE
     * committing. Especially the last: the waste is what the Syndicate
     * fines you for, so "what will I be carrying when I arrive" is part of
     * the plan, not a surprise at the other end. */
    var hot = Slip.milRunning(ship);
    var burn = Slip.militaryBurn(ship, d);
    var slugs = Slip.milFuelOf ? Slip.milFuelOf(ship) : 0;
    var enoughFuel = hot ? burn.fuel <= slugs : fuel <= ship.fuel;
    var banned = wasteBanned(galaxy, toStar);
    /* A CHECKPOINT IS NOT A SHORTFALL, and it is quoted separately for that
     * reason: `shortfall` is a number of tonnes you can go and fetch, and
     * this is a door. Both make `possible` false, and the chart says which
     * one it is rather than telling a pilot with a full tank that they are
     * short by zero. */
    var bar = restrictionOf(toStar);
    var barred = bar && barredFrom(toStar, ship);
    return {
      from: fromStar, to: toStar, distance: d,
      fuel: hot ? 0 : fuel, seconds: jumpSeconds(d, ship),
      /* What the corridor will move you at, so the chart can say it plainly.
       * A pilot deciding whether to drop cargo before a chase needs the
       * hours-per-light-year figure, not just the total. */
      hoursPerLy: Slip.hoursPerLyFor(Slip.allUpMass(ship), ship),
      hullClass: Slip.hullClassFor(Slip.allUpMass(ship)).id,
      military: hot,
      slugs: burn.fuel,
      waste: burn.waste,
      /* Would arriving like this be an offence where you are going? Quoted
       * whether or not you are running hot, because waste already in the
       * hold from a previous leg is the same offence. */
      wasteBan: banned,
      wasteAboard: ((ship.cargo && ship.cargo.waste) || 0) + burn.waste,
      arrivesDirty: banned &&
        (((ship.cargo && ship.cargo.waste) || 0) + burn.waste) > 0,
      /* What is behind the checkpoint, whether or not you can pass it: a
       * pilot who knows a prison is there and cannot get in is in a
       * different position from one who does not know why the course will
       * not lay in. */
      restricted: bar,
      barred: !!barred,
      /* No slipspace drive, no corridor (2026-11-09, Slipspace.hasDriveCore).
       * Every ship is given one, so this is a guard, said in words. */
      noDrive: !(Slip.hasDriveCore ? Slip.hasDriveCore(ship) : true),
      possible: enoughFuel && !barred && toStar !== fromStar &&
                (Slip.hasDriveCore ? Slip.hasDriveCore(ship) : true),
      shortfall: hot ? Math.max(0, burn.fuel - slugs)
                     : Math.max(0, fuel - ship.fuel)
    };
  }

  /* What a star's system is generated with: its owner, or - nobody's star,
   * 2026-10-24 - EMPTY: the star, its worlds, rings and belts, no ports.
   * One function for every caller (the game's system cache, the chart's
   * preview, the wars' summary) so no two of them can disagree about
   * whether a system has anybody in it. */
  function systemOpts(galaxy, star) {
    if (!galaxy || !star) return undefined;
    var fac = galaxy.factionById ? galaxy.factionById[star.factionId] : null;
    /* The star's restriction travels with it (2026-11-10): a warship yard
     * or a penal colony is the one place a classified installation is
     * certain to be, and generate.js cannot read the galaxy to find out. */
    var restricted = star.restricted || null;
    /* What this star is hiding, if anything, as the galaxy allocated it.
     * generate.js builds what it is handed and decides nothing itself. */
    var site = star.blackSite || null;
    if (fac) return { faction: fac, allFactions: galaxy.factions, restricted: restricted, blackSite: site };
    return { empty: true, allFactions: galaxy.factions, restricted: restricted, blackSite: site };
  }
  function isEmpty(star) { return !!star && !star.factionId; }

  var Galaxy = {
    LY: LY,
    systemOpts: systemOpts,
    isEmpty: isEmpty,
    CLAIMED_SHARE: CLAIMED_SHARE,
    CAPITAL0_NEAR_HOME_LY: CAPITAL0_NEAR_HOME_LY,
    FRONTIER_OUTPOSTS: FRONTIER_OUTPOSTS,
    DEFAULT_STARS: DEFAULT_STARS,
    EXOTIC_PER: EXOTIC_PER, EXOTIC_REACH: EXOTIC_REACH, EXOTIC_CLAIM_LY: EXOTIC_CLAIM_LY,
    MAGNETARS_PER_MAP: MAGNETARS_PER_MAP, MAGNETAR_HOP: MAGNETAR_HOP,
    CLUSTER_RADIUS: CLUSTER_RADIUS,
    FUEL_PER_LY_PER_TONNE: FUEL_PER_LY_PER_TONNE,
    HOURS_PER_LY: HOURS_PER_LY,
    build: build,
    distance3: distance3,
    jumpFuel: jumpFuel,
    jumpSeconds: jumpSeconds,
    maxRange: maxRange,
    reachable: reachable,
    jumpPlan: jumpPlan,
    wasteBanned: wasteBanned,
    control: control,
    restrictionOf: restrictionOf,
    barredFrom: barredFrom,
    chartOffer: chartOffer,
    assignBlackSites: assignBlackSites,
    SITE_PER_ORG_LO: SITE_PER_ORG_LO, SITE_PER_ORG_HI: SITE_PER_ORG_HI,
    SITE_CACHE_LO: SITE_CACHE_LO, SITE_CACHE_HI: SITE_CACHE_HI,
    rivalsOf: rivalsOf,
    CHART_RADIUS_LY: CHART_RADIUS_LY,
    SYNDICATE_HOLDS: SYNDICATE_HOLDS,
    SYNDICATE_SHARE: SYNDICATE_SHARE,
    PIRATE_BANDS: PIRATE_BANDS,
    PIRATE_BAND_STARS: PIRATE_BAND_STARS,
    MINOR_POWERS: MINOR_POWERS,
    MINOR_SHARE: MINOR_SHARE
  };

  global.Galaxy = Galaxy;
  if (typeof module !== 'undefined' && module.exports) module.exports = Galaxy;
})(typeof window !== 'undefined' ? window : globalThis);
