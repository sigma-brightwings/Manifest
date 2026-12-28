/* outposts.js - an outpost on a claim, built by the drones already on it
 * (2026-11-19). Mining rung 5's ground half (claude/mining-and-survey.md).
 *
 * Astra: "Outposts are constructed by mining drones." And: "Drilling teams
 * are engineers that can be ordered to work on the surface at an outpost"
 * (that is the next slice; an outpost is where they will stand). The
 * Crawler builds stations; an outpost is the thing smaller than a station
 * that the agreed design said would be built by something smaller than a
 * Crawler (claude/crawler-and-station-modules.md: "comsats and drone bases
 * are built by something smaller").
 *
 * WHAT IT IS. An unmanned base standing on one of your drones' ground, on
 * a claim with at least two of your drones on it. The Guild sells the
 * frame (OUTPOST_FEE) and the drones build it: while they build, they dig
 * nothing, so the price is partly their time. Once it stands:
 *   - every drone on the claim delivers to its bins, so each holds
 *     OUTPOST_HOPPER rather than a drone's own 30 t;
 *   - you empty the whole claim at the outpost (N beside it), rather than
 *     landing beside each drone in turn;
 *   - it is harder to strip: thieves come half as often;
 *   - and it is where a drilling team will work.
 *
 * ON THE RAILS, like the drones. An outpost is a record with the time it
 * was ordered and the time it stands; the building is a pure function of
 * the clock, so skipping a month gives the right answer and nothing ticks.
 * The drones' hoppers are re-based to the day it stands (they dig nothing
 * before), which is what makes the bigger bins exact rather than
 * retroactive.
 *
 * Saved: G.outposts.
 */
(function (global) {
  'use strict';

  var DAY = 86400;
  var OUTPOST_FEE = 15000;          // cr: the Guild's frame (Claude's number)
  var OUTPOST_MIN_DRONES = 2;
  var OUTPOST_WORK = 40;            // drone-days of building
  var OUTPOST_HOPPER = 90;          // t a drone holds once it feeds the bins
  var OUTPOST_STRIP = 0.5;          // thieves come this much as often

  function Cl() { return global.Claims; }
  function starOf(G) { return (G.here && G.here.id) || 'sys'; }
  function list(G) { return (G && G.outposts) || []; }

  /* ONE PER CLAIM ON A WORLD, ONE PER ROCK IN A BELT (2026-12-13). A belt's
   * claim is the whole belt, so an outpost found by its claim alone would
   * raise the bins of, pause and empty every drone in the field. A record on
   * a rock carries `rock`, as a drone's does, and is that rock's: it is
   * never the claim's answer, and everything that starts from a drone asks
   * forDrone. Rock ids repeat from system to system, hence the star. */
  function onClaim(G, key) {
    var l = list(G);
    for (var i = 0; i < l.length; i++) if (l[i].key === key && !l[i].rock) return l[i];
    return null;
  }
  function onRock(G, rockId, star) {
    var l = list(G), at = star || starOf(G);
    for (var i = 0; i < l.length; i++) if (l[i].rock && l[i].body === rockId && l[i].star === at) return l[i];
    return null;
  }
  /* The outpost this drone feeds. */
  function forDrone(G, d) { return d.rock ? onRock(G, d.body, d.star) : onClaim(G, d.key); }
  /* The drones that feed this outpost. */
  function dronesOf(G, op) {
    if (!op.rock) return dronesOn(G, op.key);
    return (G.drones || []).filter(function (d) { return d.rock && d.body === op.body && d.star === op.star; });
  }
  /* The body it stands on, at the size that is left of it. A rock's
   * stand-in is not there after a load (claims.js bodyOf has the why), and
   * a fresh one is made at the size the seed says, not the size the beam
   * has cut it to: the site and the outpost would stand off its ground. */
  function bodyOf(G, sys, op) {
    var C = Cl(), b = C && C.bodyOf ? C.bodyOf(sys, op) : (sys && sys.byId ? sys.byId[op.body] : null);
    var R = global.Rings, M = global.Mining;
    if (b && b.rockRef && R && M && M.worn && G) {
      var m = R.fieldMember(b.rockRef.field, b.rockRef.i, sys, 0);
      b.radius = M.worn(G, { id: b.id, size: m.size, kind: b.rockRef.kind }).size;
    }
    return b;
  }
  function standing(op, t) { return !!op && t >= op.doneAt; }
  /* The finished outpost on this claim, if any. */
  function standingOn(G, key, t) {
    var op = onClaim(G, key);
    return standing(op, t) ? op : null;
  }
  function dronesOn(G, key) {
    return (G.drones || []).filter(function (d) { return d.key === key; });
  }
  function daysFor(n) { return OUTPOST_WORK / Math.max(1, n); }

  /* What a drone holds: its own 30 t, or the outpost's bins once the
   * outpost stood before the drone was last re-based. Read by
   * Claims.hopper, so the rule lives here and the hopper stays closed-form. */
  function capFor(G, d) {
    var op = forDrone(G, d);
    var C = Cl(), base = C ? C.HOPPER : 30;
    return op && op.doneAt <= (d.baseT || 0) ? OUTPOST_HOPPER : base;
  }

  /* Why the drone at this spot cannot start an outpost, or null. */
  function refusal(G, sys, t, droneId) {
    var C = Cl();
    if (!C) return 'no Guild here';
    var d = (G.drones || []).filter(function (x) { return x.id === droneId; })[0];
    if (!d) return 'pick one of your drones on the map';
    if (d.star !== starOf(G)) return 'that drone is in another system';
    if (d.rock) return ON_FOOT;
    if (!C.claimFor(G, d.key, t)) return 'the claim on ' + d.name + ' has lapsed - renew it at any desk';
    var op = onClaim(G, d.key);
    if (op) return standing(op, t) ? 'there is already an outpost on ' + d.name
                                   : 'the drones are already building one on ' + d.name;
    var n = dronesOn(G, d.key).length;
    if (n < OUTPOST_MIN_DRONES) return 'it takes ' + OUTPOST_MIN_DRONES + ' drones on the claim - there ' + (n === 1 ? 'is 1' : 'are ' + n);
    if (!G.ship || G.ship.credits < OUTPOST_FEE) return 'the frame is ' + OUTPOST_FEE.toLocaleString('en-US') + ' cr';
    return null;
  }

  /* Order it. The drones stop digging until it stands: each is settled at
   * what it holds now and re-based to the day it is done. */
  function order(G, sys, t, droneId) {
    var why = refusal(G, sys, t, droneId);
    if (why) return { ok: false, why: why };
    var C = Cl();
    var d = (G.drones || []).filter(function (x) { return x.id === droneId; })[0];
    var crew = dronesOn(G, d.key);
    var doneAt = t + daysFor(crew.length) * DAY;
    crew.forEach(function (x) {
      x.base = C.hopper(G, x, t).tonnes;
      x.baseT = doneAt;
      x.stripRate = (x.stripRate || C.stripRate(sys)) * OUTPOST_STRIP;
    });
    G.ship.credits -= OUTPOST_FEE;
    G.outposts = G.outposts || [];
    var op = { id: 'op-' + d.key + '-' + Math.round(t), key: d.key, star: d.star, body: d.body, name: d.name,
               at: { lat: d.at.lat, lon: d.at.lon, elevation: 0 }, orderedAt: t, doneAt: doneAt,
               drones: crew.length, announced: false };
    G.outposts.push(op);
    var days = Math.round(daysFor(crew.length));
    if (global.Journal && global.Journal.add) {
      global.Journal.add(G, 'build', 'Ordered an outpost on ' + d.name + ' - ' + crew.length + ' drones building, about ' + days + ' days');
    }
    return { ok: true, outpost: op,
             text: 'The Guild\'s frame is going down to ' + d.name + '. ' + crew.length + ' drones stop digging to build it - about ' +
                   days + ' days. Once it stands they each hold ' + OUTPOST_HOPPER + ' t, and you empty the claim at the outpost.' };
  }

  /* ==== THE CREWED POD (2026-12-12) ======================================
   * Astra: "add the ability to have a deluxe drone pod which can take a
   * crew of 2 with to establish a station if the vein is good enough."
   *
   * The outpost above is the patient way: two drones already digging, the
   * Guild's frame, and the drones stop to build it for weeks. The crewed
   * pod is the dear, quick one. It goes down like a drone pod - from orbit
   * at once, on a drop pip, or down the ramp - carrying its own digger, its
   * own frame and two of your crew, and what it leaves is this same
   * outpost, ordered and standing in POD_BUILD_DAYS. Nothing downstream
   * knows the difference: the bins, the theft rate, the dig and the port
   * it can become are the outpost's.
   *
   * "IF THE VEIN IS GOOD ENOUGH" is the map's own word RICH, grade 0.55.
   * Measured before it was chosen (doctrine 6), 2026-12-12, 928 worlds in
   * 40 systems of 'kawartha': the best ground on a world is RICH or better
   * on 67% of them and BONANZA (0.8) on 23%; a quarter of all ground is
   * RICH. So most systems have somewhere to found one and most cells are
   * not it - the survey has to be read. BONANZA would have shut out three
   * worlds in four.
   *
   * THE TWO ARE YOUR CREW, AND THEY ARE GONE FROM THE SHIP. They are marked
   * out at the outpost exactly as a drilling team is, so everything that
   * counts who is aboard already leaves them out, and recallTeam fetches
   * them. Engineers go first, because an engineer down there can dig: the
   * founders who are engineers count toward a drilling team without being
   * fetched back aboard first (engineersFor). */
  var POD_MIN_GRADE = 0.55;         // RICH
  var POD_CREW = 2;
  var POD_BUILD_DAYS = 5;           // Claude's number: against 20 for two drones
  var POD_CREW_FUEL = 1.0;          // t of reaction mass: a pod with people in it
  function presentCrew(G) {
    var Cw = global.Crew;
    return Cw && Cw.present ? Cw.present(G.ship) : ((G.ship && G.ship.crew) || []).filter(function (p) { return p && !p.out; });
  }
  /* Who goes: engineers first, then whoever is least missed (lowest rating). */
  function foundersFrom(G) {
    return presentCrew(G).slice().sort(function (a, b) {
      var ea = a.role === 'engineer' ? 0 : 1, eb = b.role === 'engineer' ? 0 : 1;
      return ea - eb || (a.rating || 1) - (b.rating || 1);
    }).slice(0, POD_CREW);
  }
  /* ==== ON A ROCK, ON FOOT (2026-12-13) ==================================
   * Astra: "let the crew walk out onto the rock to set up a mining outpost".
   * A rock has no ground map to pick a cell off and no orbit to drop a pod
   * from; what it has is you, standing on it. So the frame comes out of the
   * hold and goes down where you are, with two of your crew, and it is the
   * same outpost from then on, scoped to its rock.
   *
   * No drone is needed to found it and no grade is asked for: those buy a
   * world's outpost its bins, and this one is also somewhere to live. The
   * drone comes after - it is what levels the site.
   *
   * ROCK_MIN was measured (2026-12-12, 30,268 landable rocks in 40 systems
   * of 'kawartha'): radius p10 62 m, median 167. At 100 m a 20 m floor is
   * cut 3.9 m deep at worst and there is still a hillside of rock over
   * whoever lives under it; at 50 m it is 6 m and half the rock. */
  var ROCK_MIN = 0.10;              // km radius
  var SHIP_CLEAR = 0.030;           // km over the ground from her feet
  var ON_FOOT = 'found it on foot - land there, step off and press F';
  function dirOfSpot(at) { var c = Math.cos(at.lat); return [c * Math.cos(at.lon), c * Math.sin(at.lon), Math.sin(at.lat)]; }
  /* The site is picked when the frame goes down, clear of everything that
   * already stands there, because a drone has to be told once where to dig. */
  function pickSite(G, rock, at) {
    var keep = [];
    if (G.ship && G.ship.landedAt && G.ship.landedAt.body === rock.id) keep.push(dirOfSpot(G.ship.landedAt));
    (G.drones || []).forEach(function (d) { if (d.rock && d.body === rock.id && d.star === starOf(G)) keep.push(dirOfSpot(d.at)); });
    return global.RockShelf ? global.RockShelf.site(rock.rockRef.shape, rock.radius, dirOfSpot(at), keep) : null;
  }
  function footCheck(G, sys, t, rock, at) {
    var C = Cl(), Sim = global.Sim, V = global.V;
    if (!C || !Sim || !rock || !rock.rockRef || !at) return { why: 'no rock here to found it on' };
    var belt = null;
    (sys.belts || []).forEach(function (b) { if (b.id === rock.rockRef.beltId) belt = b; });
    if (!belt || !C.claimFor(G, C.keyOf(G, belt.id), t)) return { why: 'no live claim on ' + (belt ? belt.name : 'this belt') + ' - file one at any desk' };
    if (onRock(G, rock.id)) return { why: 'your people are already on this rock' };
    if (rock.radius < ROCK_MIN) return { why: rock.name + ' is too small to dig into - it wants 100 m of rock all round' };
    var n = presentCrew(G).length;
    if (n < POD_CREW) return { why: 'a frame takes two of your crew - there ' + (n === 1 ? 'is 1' : 'are ' + n) + ' aboard' };
    if (!G.ship || G.ship.credits < OUTPOST_FEE) return { why: 'the frame is ' + OUTPOST_FEE.toLocaleString('en-US') + ' cr' };
    var sa = G.ship.landedAt;
    if (sa && sa.body === rock.id) {
      var p = Sim.surfaceOffset(rock, { lat: at.lat, lon: at.lon, elevation: 0 }, t).pos;
      var q = Sim.surfaceOffset(rock, { lat: sa.lat, lon: sa.lon, elevation: 0 }, t).pos;
      if (V.dist(p, q) < SHIP_CLEAR) return { why: 'too close to the ship - walk 30 m clear of her' };
    }
    var site = pickSite(G, rock, at);
    if (!site) return { why: 'no ground here will level for a pad' };
    return { belt: belt, site: site };
  }
  function footRefusal(G, sys, t, rock, at) { return footCheck(G, sys, t, rock, at).why || null; }
  function foundOnFoot(G, sys, t, rock, at) {
    var ck = footCheck(G, sys, t, rock, at);
    if (ck.why) return { ok: false, why: ck.why };
    var C = Cl(), rr = rock.rockRef, who = foundersFrom(G), key = C.keyOf(G, ck.belt.id), doneAt = t + POD_BUILD_DAYS * DAY;
    G.outposts = G.outposts || [];
    var op = { id: 'op-' + key + '-' + rr.i + '-' + Math.round(t), key: key, star: starOf(G), body: rock.id, name: rock.name,
               rock: { beltId: rr.beltId, fieldId: rr.fieldId, i: rr.i }, site: ck.site,
               at: { lat: at.lat, lon: at.lon, elevation: 0 }, orderedAt: t, doneAt: doneAt,
               drones: 0, announced: false, founded: 'foot',
               founders: who.map(function (p) { return { id: p.id, name: p.name, role: p.role, rating: p.rating }; }) };
    /* Whatever is digging here stops to help, as `order` has it on a world. */
    var mine = dronesOf(G, op);
    mine.forEach(function (d) {
      d.base = C.hopper(G, d, t).tonnes; d.baseT = doneAt;
      d.stripRate = (d.stripRate || C.stripRate(sys)) * OUTPOST_STRIP;
    });
    op.drones = mine.length;
    G.ship.credits -= OUTPOST_FEE;
    who.forEach(function (p) { p.out = 'outpost'; p.outpost = op.id; });
    G.outposts.push(op);
    var names = who.map(function (p) { return p.name; }).join(' and ');
    if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', 'Founded an outpost on ' + rock.name + ', on foot - ' + names + ' stay with it');
    return { ok: true, outpost: op,
             text: names + ' stay on ' + rock.name + ' to put the frame up. It stands in ' + POD_BUILD_DAYS + ' days' +
                   (mine.length ? '.' : '; a drone planted on this rock will level a site beside it.') };
  }

  /* ==== THE DRONE LEVELS THE SITE (2026-12-13) ============================
   * Astra: "The mining drone will FLATTEN it out on its own later for
   * construction." Nobody orders it: a drone on the rock of a standing
   * outpost digs its ordinary ore, and where it digs is the site.
   *
   * A NOMINAL TONNAGE, NOT THE SHELF'S REAL VOLUME. The volume is thousands
   * of tonnes on a small rock - centuries at under half a tonne a day - and
   * next to nothing on a big one, whose faces are flat for a hundred metres
   * already. So the site is level when LEVEL_T has come out of the rock
   * since the outpost stood: about ten days for one drone in the median
   * belt, seventeen in a poor one (measured over 93 belts, 2026-12-12: a
   * drone digs 0.20 / 0.34 / 0.40 t a day at p10 / median / p90).
   *
   * A FULL BIN DOES NOT STOP IT, though it stops the ore: the spoil goes
   * over the side. A site that waited on somebody emptying a hopper would
   * be a site that never got done.
   *
   * On the rails, like the dig: the work at a moment and the rate since,
   * re-based when the drones on the rock or the end of the claim change, so
   * skipping a month is exact. `until` is the claim's end - a drone does not
   * dig ground you no longer hold - and renewing it starts again from there
   * without counting the gap. */
  var LEVEL_T = 3.5;
  function levelled(op, t) {
    var v = op && op.level;
    if (!v) return 0;
    return Math.max(0, Math.min(1, (v.work + v.rate * Math.max(0, Math.min(t, v.until) - v.at) / DAY) / LEVEL_T));
  }
  function levelRate(G, op) {
    var C = Cl(), r = 0;
    dronesOf(G, op).forEach(function (d) { r += (C ? C.DRONE_RATE : 0) * (d.grade || 0); });
    return r;
  }
  /* The day it will be level at the going rate, or Infinity. */
  function levelDoneAt(op) {
    var v = op && op.level;
    if (!v) return Infinity;
    if (v.work >= LEVEL_T) return v.at;
    var at = v.rate > 0 ? v.at + (LEVEL_T - v.work) / v.rate * DAY : Infinity;
    return at <= v.until + 1 ? at : Infinity;
  }
  function tickLevel(G, sys, t, hooks) {
    var n = 0;
    list(G).forEach(function (op) {
      if (!op.rock || !op.site || t < op.doneAt) return;
      var claim = G.claims && G.claims[op.key], until = claim ? claim.until : op.doneAt, rate = levelRate(G, op), v = op.level;
      /* First asked after it stood, however long after: the drones that were
       * waiting for it started that day. */
      if (!v) op.level = { work: 0, at: op.doneAt, rate: rate, until: until };
      else if (levelled(op, t) < 1 && (v.rate !== rate || v.until !== until)) {
        op.level = { work: levelled(op, t) * LEVEL_T, at: t, rate: rate, until: until };
      }
      if (!op.levelSaid && levelled(op, t) >= 1) {
        op.levelSaid = true; n++;
        if (hooks && hooks.say) hooks.say('The site on ' + op.name + ' is level  -  a pad can go down there', 8);
        if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', 'The site on ' + op.name + ' is level');
      }
    });
    return n;
  }
  /* The cut, put on the rocks' stand-ins where the ground and the drawing
   * both read it (sim.js rockFace), and taken off any that should not have
   * it: the stand-ins belong to the system, and a system outlives a career. */
  function refreshShelves(G, sys, t) {
    if (!sys) return;
    var now = {}, pads = [];
    list(G).forEach(function (op) {
      if (!op.rock || !op.site || op.star !== starOf(G)) return;
      var b = bodyOf(G, sys, op);
      if (!b) return;
      now[b.id] = true;
      if (!b.shelf || b.shelf.spec !== op.site) b.shelf = { spec: op.site, p: 0 };
      b.shelf.p = levelled(op, t);
      if (op.port) pads.push(portBody(sys, op, b));
    });
    (sys.rockPads || []).forEach(function (p) { if (pads.indexOf(p) < 0) delete sys.byId[p.id]; });
    sys.rockPads = pads;
    (sys.shelved || []).forEach(function (id) { if (!now[id] && sys.byId[id]) sys.byId[id].shelf = null; });
    sys.shelved = Object.keys(now);
  }

  /* ==== A ROCK WITH PEOPLE ON IT (2026-12-13) =============================
   * A rock can be cut to nothing (mining.js carve) or broken by a torpedo,
   * and a drone on one has always simply been lost with it. People are not
   * drones. Astra, 2026-12-12, approving the rule: your own laser and your
   * own torpedoes refuse the rock, in words; and if it is destroyed all the
   * same, the outpost and the port are lost and everybody on it is adrift to
   * be picked up, never dead.
   *
   * It is refused for an outpost of yours whether or not anybody is down
   * there at that moment: a frame and a port are not rubble either. */
  /* THE PEOPLE ON A ROCK ARE YOURS, NOT A SHIP'S (the branch review). They are
   * on the books of whichever ship left them, and buying another hull files
   * that one's books away with it - and the port then said nobody lived
   * there. So whoever is at a rock outpost is moved onto the books of the
   * ship you are flying. A world's drilling team stays its own ship's, as it
   * always was: that one is crew set to a job, and says so. */
  function gatherResidents(G) {
    if (!G.ship || !(G.fleet && G.fleet.length)) return;
    var mine = {};
    list(G).forEach(function (op) { if (op.rock) mine[op.id] = true; });
    G.fleet.forEach(function (sh) {
      if (!sh || !sh.crew || !sh.crew.some(function (p) { return p && p.out === 'outpost' && mine[p.outpost]; })) return;
      var go = sh.crew.filter(function (p) { return p && p.out === 'outpost' && mine[p.outpost]; });
      sh.crew = sh.crew.filter(function (p) { return go.indexOf(p) < 0; });
      go.forEach(function (p) {
        if ((G.ship.crew || []).some(function (q) { return q.id === p.id; })) return;
        /* Moved, not signed (crew.js join with `keep`, 2026-12-28): she is
         * the same hand on another of your ships' books and keeps the day
         * she joined. */
        var Cw = global.Crew;
        if (Cw && Cw.join) Cw.join(G, G.ship, p, null, { keep: true });
        else (G.ship.crew = (G.ship.crew || []).slice()).push(p);
      });
    });
  }
  function occupied(G, rockId) { return onRock(G, rockId) ? 'your people are on it' : null; }
  /* The names to say: "Ana", "Ana and Bo", "Ana, Bo and Kes". */
  function namesOf(l) {
    var n = l.map(function (p) { return p.name; });
    return n.length < 2 ? (n[0] || '') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }
  /* Every rock outpost whose rock is gone, and one line for each. */
  function sweepRocks(G, sys, t) {
    var M = global.Mining, Out = global.Outside, Sim = global.Sim, out = [];
    if (!M || !M.isGone || !sys || !list(G).length) return out;
    G.outposts = list(G).filter(function (op) {
      if (!op.rock || op.star !== starOf(G) || !M.isGone(G, { id: op.body })) return true;
      var b = bodyOf(G, sys, op), st = b && Sim ? Sim.bodyState(b, sys, t) : { pos: G.ship.pos, vel: G.ship.vel };
      gatherResidents(G);
      var lost = teamAboardBooks(G, op).slice();
      lost.forEach(function (p) { delete p.outpost; });
      if (Out && Out.castAdrift) Out.castAdrift(G, lost, st.pos, st.vel, t, op.body);
      /* A lock on the first of them: "fly to them" needs a them. */
      if (lost.length) G.navTarget = { kind: 'adrift', id: lost[0].id };
      if (G.rockOutpostPanel === op.id) G.rockOutpostPanel = null;
      var line = op.name + ' is destroyed. The outpost is lost' + (lost.length ? '; ' + namesOf(lost) + ' got out in rescue pods - fly to them.' : '.');
      if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', line);
      out.push(line);
      return false;
    });
    if (out.length) refreshShelves(G, sys, t);
    return out;
  }

  /* Why a crewed pod cannot found an outpost on this cell, or null.
   * `opts.placing`: a pip is being set - leave out what depends on where
   * the ship is at the moment of release (range, the burn). */
  function foundRefusal(G, sys, t, world, cell, opts) {
    var C = Cl(), S = global.Survey;
    if (!C || !S) return 'no Guild here';
    if (world && world.rockRef) return ON_FOOT;
    if (!world || !(cell >= 0)) return 'no ground picked';
    if (!(G.ship && G.ship.crewPods > 0)) return 'no crewed pod aboard - the Guild desk sells them';
    if (world.kind !== 'planet' && world.kind !== 'moon') return (world.name || 'that') + ' is too small to found a station on - a drone will do there';
    var key = C.keyOf(G, world.id);
    if (!C.claimFor(G, key, t)) return 'no live claim on ' + world.name + ' - file one at any desk';
    var op = onClaim(G, key);
    if (op) return standing(op, t) ? 'there is already an outpost on ' + world.name : 'they are already building one on ' + world.name;
    /* The ground, by the same reading a drone would dig it on. */
    var dry = C.deployAt(G, sys, t, world, cell, { own: true, dry: true, fuel: 0 });
    if (!dry.ok && !/too far|land on your claim/.test(dry.why || '')) return dry.why;
    var best = dry.ok ? dry.best : null;
    if (!best) {
      /* Out of range of a drop: the ground can still be judged for a pip. */
      var rec = G.surveys && G.surveys[key];
      if (!rec || !S.cellsOf(rec)[cell]) return 'that ground is not mapped - fly over it first';
      var rows = S.groundAt(world, sys, cell).filter(function (g) { return g.cid !== 'hydrogen' && S.cellRead(rec, g.cid, cell); });
      rows.sort(function (a, b) { return b.grade - a.grade; });
      best = rows[0] ? { cid: rows[0].cid, grade: rows[0].grade, name: (S.NAMES[rows[0].cid] || rows[0].cid) } : null;
      if (!best) return 'nothing your survey has read there';
    }
    if (!(best.grade >= POD_MIN_GRADE)) {
      return 'the ground there is only ' + S.gradeWord(best.grade).toLowerCase() + ' ' + String(best.name).toLowerCase() +
             ' - the Guild will not found a station on less than rich ground';
    }
    var n = presentCrew(G).length;
    if (n < POD_CREW) return 'a crewed pod takes two of your crew - there ' + (n === 1 ? 'is 1' : 'are ' + n) + ' aboard';
    if (opts && opts.placing) return null;
    if (!dry.ok) return dry.why;
    if (C.landedWorld(G, sys) !== world && !(G.ship.thrusterFuel >= POD_CREW_FUEL)) {
      return 'not enough reaction mass for the crewed pod\'s burn (' + POD_CREW_FUEL.toFixed(1) + ' t)';
    }
    return null;
  }
  function found(G, sys, t, world, cell) {
    var why = foundRefusal(G, sys, t, world, cell);
    if (why) return { ok: false, why: why };
    var C = Cl(), S = global.Survey, who = foundersFrom(G);
    var landed = C.landedWorld(G, sys) === world;
    var r = C.deployAt(G, sys, t, world, cell, { own: true, fuel: POD_CREW_FUEL });
    if (!r.ok) return r;
    var d = r.drone, doneAt = t + POD_BUILD_DAYS * DAY;
    /* The digger waits for the outpost, as the drones that build one do,
     * and is watched as theirs are once it stands. */
    d.base = 0; d.baseT = doneAt;
    d.stripRate = (d.stripRate || C.stripRate(sys)) * OUTPOST_STRIP;
    G.ship.crewPods -= 1;
    G.outposts = G.outposts || [];
    var op = { id: 'op-' + d.key + '-' + Math.round(t), key: d.key, star: d.star, body: d.body, name: d.name,
               at: { lat: d.at.lat, lon: d.at.lon, elevation: 0 }, orderedAt: t, doneAt: doneAt,
               drones: 1, announced: false, founded: 'pod',
               founders: who.map(function (p) { return { id: p.id, name: p.name, role: p.role, rating: p.rating }; }) };
    who.forEach(function (p) { p.out = 'outpost'; p.outpost = op.id; });
    G.outposts.push(op);
    var names = who.map(function (p) { return p.name; }).join(' and ');
    var line = (landed ? 'Crewed pod down the ramp' : 'Crewed pod away') + ' - ' + names + ' go down to ' + world.name +
               ' to found an outpost on ' + S.gradeWord(d.grade).toLowerCase() + ' ' +
               String((S.NAMES[d.cid] || d.cid)).toLowerCase() + '. It stands in ' + POD_BUILD_DAYS + ' days' +
               (landed ? '' : ', ' + POD_CREW_FUEL.toFixed(1) + ' t of reaction mass spent') + '. Land there to fetch them back.';
    if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', 'Founded an outpost on ' + world.name + ' by crewed pod - ' + names + ' went down with it');
    return { ok: true, outpost: op, drone: d, cell: cell, text: line };
  }
  /* Engineers who could dig here: those aboard, and the founders already
   * down at this outpost who are not yet on its team. */
  function engineersFor(G, op) {
    var team = (op && op.team) || [];
    var down = ((G.ship && G.ship.crew) || []).filter(function (p) {
      return op && p.role === 'engineer' && p.out === 'outpost' && p.outpost === op.id &&
             !team.some(function (m) { return m.id === p.id; });
    });
    return engineersAboard(G).concat(down);
  }

  /* Where it stands, riding the world's spin like a pad. */
  function groundPos(sys, op, t) {
    var C = Cl(), b = C && C.bodyOf ? C.bodyOf(sys, op) : (sys && sys.byId ? sys.byId[op.body] : null), Sim = global.Sim, V = global.V;
    if (!b || !Sim || !V) return null;
    return V.add(Sim.bodyState(b, sys, t).pos, Sim.surfaceOffset(b, op.at, t).pos);
  }
  function near(G, sys, t) {
    var C = Cl(), V = global.V, s = G.ship;
    if (!C || !s || !s.landed) return null;
    var star = starOf(G), l = list(G);
    for (var i = 0; i < l.length; i++) {
      var op = l[i];
      if (op.star !== star) continue;
      /* On a rock, near is ON the rock (claims.js dronesNear has the why):
       * the ship landed there, or you on foot. */
      if (op.rock) {
        if (((s.landedAt && s.landedAt.body === op.body) || (G.eva && G.eva.on && G.eva.on.body === op.body)) && bodyOf(G, sys, op)) return op;
        continue;
      }
      var p = groundPos(sys, op, t);
      if (p && V.dist(p, s.pos) <= C.NEAR_KM) return op;
    }
    return null;
  }

  /* N at a standing outpost: empty every drone on the claim, richest
   * first, until the hold is full. */
  function daysLeft(at, t) { var n = Math.max(1, Math.ceil((at - t) / DAY - 1e-9)); return n + (n === 1 ? ' day' : ' days'); }
  function collectRefusal(G, t, op) {
    if (!standing(op, t)) return 'still being built - stands in ' + daysLeft(op.doneAt, t);
    return dronesOf(G, op).length ? null : 'no drones on ' + op.name + ' feed it now';
  }
  function collectAll(G, sys, t, op) {
    var C = Cl(), no = collectRefusal(G, t, op);
    if (no) return { ok: false, why: no };
    var ds = dronesOf(G, op);
    var Eco = global.Economy;
    ds.sort(function (a, b) {
      var va = (Eco && Eco.BY_ID[a.cid] ? Eco.BY_ID[a.cid].base : 1), vb = (Eco && Eco.BY_ID[b.cid] ? Eco.BY_ID[b.cid].base : 1);
      return vb - va;
    });
    var took = {}, total = 0, left = 0, stripped = 0;
    ds.forEach(function (d) {
      var h = C.hopper(G, d, t);
      if (h.stripped) stripped++;
      var r = C.collect(G, sys, t, d);
      if (r.taken > 0) { took[d.cid] = (took[d.cid] || 0) + r.taken; total += r.taken; }
      left += Math.floor(d.base || 0);
    });
    var S = global.Survey, parts = Object.keys(took).map(function (cid) {
      return took[cid] + ' t of ' + ((S && S.NAMES[cid]) || cid).toLowerCase();
    });
    var note = stripped ? 'somebody got into ' + (stripped === 1 ? 'one drone' : stripped + ' drones') + ' while you were away; ' : '';
    return { ok: total > 0, taken: total, left: left,
             text: note + (total > 0 ? 'From the outpost on ' + op.name + ': ' + parts.join(', ') + ' aboard' +
                                       (left >= 1 ? ' - ' + Math.floor(left) + ' t still in the bins, no room' : '')
                                     : 'the bins are empty') };
  }

  /* Said once, when an outpost stands (lazy: whenever it is first asked
   * after its day, from any system). */
  function tick(G, t, hooks) {
    var n = 0;
    gatherResidents(G);
    n += tickDig(G, t, hooks);
    /* Once the port is open your engineers wait in it: dock there (or land
     * at the old outpost) and they come aboard. */
    list(G).forEach(function (op) {
      /* (Not out of a rock's port: that one is where they live.) */
      if (op.rock || !op.port || !G.ship || !G.sys || op.star !== starOf(G)) return;
      var here = G.ship.docked === op.portId || near(G, G.sys, t) === op;
      if (!here) return;
      var back = teamAboardBooks(G, op);
      if (!back.length) return;
      back.forEach(function (p) { delete p.out; delete p.outpost; });
      var ids = back.map(function (p) { return p.id; });
      op.team = (op.team || []).filter(function (m) { return ids.indexOf(m.id) < 0; });
      if (hooks && hooks.say) hooks.say(back.map(function (p) { return p.name; }).join(', ') + ' come back aboard from ' + op.portName + '.', 6);
      n++;
    });
    list(G).forEach(function (op) {
      if (op.announced || t < op.doneAt) return;
      op.announced = true; n++;
      var line = !op.rock ? 'The outpost on ' + op.name + ' stands. Its drones are digging again, into its bins - empty them there (N).'
        : 'The outpost on ' + op.name + ' stands. ' + (dronesOf(G, op).length ? 'Its drone is digging again, and levelling a site beside it.'
                                                                              : 'It wants a drone on the rock to level a site beside it (N, on foot).');
      if (hooks && hooks.say) hooks.say(line, 7);
      if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', 'Outpost on ' + op.name + ' finished');
    });
    n += tickLevel(G, G.sys, t, hooks);
    return n;
  }

  /* ==== DRILLING TEAMS (2026-11-19) =====================================
   * Astra: "Drilling teams are engineers that can be ordered to work on the
   * surface at an outpost." The work, agreed 2026-10-17
   * (claude/drilling-and-ground-ports.md): a team digs the outpost out into
   * a ground port of your own - a mining station (stations.js foundDug),
   * with NPC traffic from the day it opens.
   *
   * WHO. The engineers off your ship's crew, set down when you are landed at
   * a standing outpost. They stay on your books and draw their wage (crew.js
   * `out`, the same flag that keeps a hand on the hull on the roster), but
   * they are not aboard: she flies without them until you fetch them back.
   *
   * HOW FAST, on the rails. Each engineer digs DIG_PER + DIG_PER_RATING x
   * their rating a day, of DIG_WORK in all: one good engineer is about a
   * hundred days, three are about a month. The dig is a record - work done
   * by a moment and the team's rate since - re-based whenever the team
   * changes, so the day it finishes is a formula and skipping time is exact.
   *
   * WHAT IT COSTS. The dig's STORES - structural alloys for the shoring,
   * DIG_STORES tonnes over the whole dig, eaten as the work is done - the
   * engineers' wages while they dig, and a station licence: a port is a
   * station, and the government licenses stations (licence.js). The
   * Syndicate's forged blank serves, as it does for a Crawler.
   *
   * Stores are hauled, not paid for in one sum (decided 2026-11-19: Astra
   * left it to Claude). Supplying your own holdings is one of the loops she
   * asked for, and a dig that eats what you bring is the first holding
   * that needs supplying. Land with alloys in the hold and unload them, or
   * pay the Guild to bring the shortfall in at STORE_CONTRACT times the
   * going rate - convenience at a price, so hauling is the cheap way. When
   * the stores run out the dig STALLS (the team waits, and draws its
   * wage) until more come. On the rails: the record holds the stock on
   * site at its moment, and work done is capped by what that stock can
   * shore, so the stall day is a formula too. A dig from before stores
   * existed has stock null, read as unlimited: it was paid for in full. */
  var DIG_WORK = 120;
  var DIG_PER = 0.6, DIG_PER_RATING = 0.2;   // a day, per engineer
  var DIG_STORES = 40;                        // t of structural alloys over the whole dig
  var STORE_GOOD = 'alloys';
  var STORE_PER_WORK = DIG_STORES / DIG_WORK; // t per unit of work
  var STORE_CONTRACT = 3;                     // x the good's base price, delivered
  var DUG_COST = 300000;                      // what the port counts as for upkeep

  function engRate(p) { return DIG_PER + DIG_PER_RATING * (p.rating || 1); }
  function teamRate(op) {
    var r = 0;
    (op.team || []).forEach(function (p) { r += engRate(p); });
    return r;
  }
  function stockOf(d) { return d.stock == null ? Infinity : d.stock; }
  function dug(op, t) {
    var d = op.dig;
    if (!d) return 0;
    var byTeam = d.rate * Math.max(0, t - d.at) / DAY;
    var byStock = stockOf(d) / STORE_PER_WORK;
    return Math.min(DIG_WORK, d.work + Math.min(byTeam, byStock));
  }
  /* Tonnes of stores on site at t. */
  function stores(op, t) {
    var d = op.dig;
    if (!d) return 0;
    var s = stockOf(d);
    return s === Infinity ? Infinity : Math.max(0, s - (dug(op, t) - d.work) * STORE_PER_WORK);
  }
  /* Tonnes still wanted to finish, over what is on site now. */
  function storesNeeded(op, t) {
    var left = (DIG_WORK - dug(op, t)) * STORE_PER_WORK - stores(op, t);
    return left > 1e-6 ? Math.ceil(left * 100 - 1e-6) / 100 : 0;
  }
  function digDoneAt(op) {
    var d = op.dig;
    if (!d) return Infinity;
    if (d.work >= DIG_WORK) return d.at;
    if (stockOf(d) / STORE_PER_WORK < DIG_WORK - d.work - 1e-9) return Infinity;
    return d.rate > 0 ? d.at + (DIG_WORK - d.work) / d.rate * DAY : Infinity;
  }
  /* The moment the stores run out under a working team, or Infinity. */
  function stallAt(op) {
    var d = op.dig;
    if (!d || !(d.rate > 0)) return Infinity;
    var w = stockOf(d) / STORE_PER_WORK;
    if (d.work + w >= DIG_WORK - 1e-9) return Infinity;
    return d.at + w / d.rate * DAY;
  }
  function rebase(op, t) {
    op.dig = op.dig || { work: 0, at: t, rate: 0, stock: 0 };
    var s = stores(op, t);
    op.dig.work = dug(op, t);
    op.dig.stock = s === Infinity ? null : Math.round(s * 1e6) / 1e6;
    op.dig.at = t;
    op.dig.rate = teamRate(op);
  }
  function contractPrice(tonnes) {
    var E = global.Economy, g = E && E.BY_ID && E.BY_ID[STORE_GOOD];
    return Math.ceil(tonnes * (g ? g.base : 265) * STORE_CONTRACT);
  }
  function heldStores(G) { return (G.ship && G.ship.cargo && G.ship.cargo[STORE_GOOD]) || 0; }

  /* Unload the alloys in your hold into the dig's stores (landed there). */
  function unloadRefusal(G, sys, t) {
    var op = near(G, sys, t);
    if (!op) return 'land at your outpost first';
    if (!standing(op, t)) return 'the outpost is still being built';
    if (op.port) return 'the dig is done';
    if (op.dig && storesNeeded(op, t) <= 0) return 'the dig has all the stores it needs';
    if (heldStores(G) <= 0) return 'no structural alloys aboard';
    return null;
  }
  function unloadStores(G, sys, t) {
    var why = unloadRefusal(G, sys, t);
    if (why) return { ok: false, why: why };
    var op = near(G, sys, t);
    rebase(op, t);
    var qty = Math.min(heldStores(G), storesNeeded(op, t));
    qty = Math.round(qty * 100) / 100;
    G.ship.cargo[STORE_GOOD] = heldStores(G) - qty;
    if (G.ship.cargo[STORE_GOOD] <= 1e-9) delete G.ship.cargo[STORE_GOOD];
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(G.ship);
    op.dig.stock = (op.dig.stock || 0) + qty;
    delete op.dig.stallSaid;
    var need = storesNeeded(op, t);
    return { ok: true, tonnes: qty, text: qty + ' t of alloys unloaded for the dig on ' + op.name + '.' +
             (need > 0 ? ' It wants ' + need + ' t more to finish.' : ' That is all it needs.') };
  }
  /* Or pay the Guild to bring the whole shortfall in. */
  function contractRefusal(G, sys, t) {
    var op = near(G, sys, t);
    if (!op) return 'land at your outpost first';
    if (!standing(op, t)) return 'the outpost is still being built';
    if (op.port) return 'the dig is done';
    var need = op.dig ? storesNeeded(op, t) : DIG_STORES;
    if (need <= 0) return 'the dig has all the stores it needs';
    if (!G.ship || G.ship.credits < contractPrice(need)) return 'the Guild wants ' + contractPrice(need).toLocaleString('en-US') + ' cr to bring ' + need + ' t in';
    return null;
  }
  function contractStores(G, sys, t) {
    var why = contractRefusal(G, sys, t);
    if (why) return { ok: false, why: why };
    var op = near(G, sys, t);
    rebase(op, t);
    var need = storesNeeded(op, t), cost = contractPrice(need);
    G.ship.credits -= cost;
    op.dig.stock = (op.dig.stock || 0) + need;
    delete op.dig.stallSaid;
    return { ok: true, tonnes: need, cost: cost,
             text: 'The Guild brings ' + need + ' t of alloys down to ' + op.name + ' for ' + cost.toLocaleString('en-US') + ' cr. The dig has all it needs.' };
  }
  /* Engineers aboard and inside her, who could go down. */
  function engineersAboard(G) {
    var Cw = global.Crew;
    var list = Cw && Cw.present ? Cw.present(G.ship) : ((G.ship && G.ship.crew) || []).filter(function (p) { return !p.out; });
    return list.filter(function (p) { return p.role === 'engineer'; });
  }
  /* Your engineers on this ship's books who are down at this outpost. */
  function teamAboardBooks(G, op) {
    return ((G.ship && G.ship.crew) || []).filter(function (p) { return p.out === 'outpost' && p.outpost === op.id; });
  }

  function postRefusal(G, sys, t) {
    var op = near(G, sys, t);
    if (!op) return 'land at your outpost first';
    if (!standing(op, t)) return 'the outpost is still being built';
    if (op.port) return 'the dig is done - ' + op.portName + ' stands there now';
    /* A pad wants level ground, so on a rock the drone's work comes first. */
    if (op.rock && levelled(op, t) < 1) {
      var lv = levelDoneAt(op);
      return 'the site is not level yet - ' + (lv < Infinity ? daysLeft(lv, t) : siteWords(G, op, t));
    }
    if (!engineersFor(G, op).length) return 'no engineers aboard - a crew hall can sign one on';
    /* (No station licence for a rock's port: it trades with nobody.) */
    if (!op.rock && (!op.dig || !op.dig.paid)) {
      var L = global.Licence;
      if (L && L.needed && L.needed(sys) && !(L.rec && L.rec(G, sys)) && !((G.forgedBlanks || 0) > 0)) {
        return 'a port needs a station licence here - buy one on the police channel';
      }
    }
    return null;
  }

  /* Set every engineer aboard down at the outpost you are landed at. */
  function postTeam(G, sys, t, hooks) {
    var why = postRefusal(G, sys, t);
    if (why) return { ok: false, why: why };
    var op = near(G, sys, t), first = !op.dig || !op.dig.paid, licNote = '';
    if (first) {
      var L = global.Licence;
      var lic = !op.rock && L && L.forFounding ? L.forFounding(G, sys, t, hooks) : { ok: true, none: true };
      if (!lic.ok) return { ok: false, why: lic.why };
      op.licence = lic.none ? null : { fac: lic.rec.fac, forged: !!lic.rec.forged };
      if (lic.forged) licNote = ' A forged licence went in with the papers.';
    }
    rebase(op, t);
    op.dig.paid = true;
    var eng = engineersFor(G, op);
    op.team = op.team || [];
    eng.forEach(function (p) {
      p.out = 'outpost'; p.outpost = op.id;
      op.team.push({ id: p.id, name: p.name, rating: p.rating });
    });
    op.dig.rate = teamRate(op);
    op.ship = (G.ship && (G.ship.shipName || G.ship.name)) || null;
    delete op.dig.stallSaid;
    var done = digDoneAt(op), days = Math.ceil((done - t) / DAY);
    var names = eng.map(function (p) { return p.name; }).join(', ');
    var stallD = stallAt(op), need = storesNeeded(op, t);
    var pace = done < Infinity
      ? 'At this pace the port is dug in about ' + days + ' days.'
      : stallD > t
        ? 'The stores on site last about ' + Math.max(1, Math.round((stallD - t) / DAY)) + ' days; the dig wants ' + need + ' t more alloys to finish.'
        : 'There are no stores on site: they wait until ' + need + ' t of structural alloys come down.';
    var line = names + ' ' + (eng.length === 1 ? 'goes' : 'go') + ' down to the outpost on ' + op.name + ' to dig. ' +
               pace + licNote;
    if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', line);
    return { ok: true, text: line, days: days };
  }

  /* Fetch your engineers back aboard, at the outpost (or at the port it
   * became). The dig keeps what they did. */
  function recallRefusal(G, sys, t) {
    var op = near(G, sys, t) || dockedAtDug(G, sys);
    if (!op) return 'land at the outpost to fetch them';
    if (!teamAboardBooks(G, op).length) return 'none of this ship\'s crew are down there';
    return null;
  }
  function dockedAtDug(G, sys) {
    var s = G.ship;
    if (!s || !s.docked) return null;
    var l = list(G);
    for (var i = 0; i < l.length; i++) if (l[i].port && l[i].portId === s.docked) return l[i];
    return null;
  }
  function recallTeam(G, sys, t) {
    var why = recallRefusal(G, sys, t);
    if (why) return { ok: false, why: why };
    var op = near(G, sys, t) || dockedAtDug(G, sys);
    if (!op.port) rebase(op, t);
    var back = teamAboardBooks(G, op);
    var ids = back.map(function (p) { return p.id; });
    back.forEach(function (p) { delete p.out; delete p.outpost; });
    op.team = (op.team || []).filter(function (m) { return ids.indexOf(m.id) < 0; });
    if (!op.port && op.dig) op.dig.rate = teamRate(op);
    var line = back.map(function (p) { return p.name; }).join(', ') + ' back aboard' +
               (op.port ? '.'
                : !op.dig ? '; the outpost keeps its bins filling without them.'   // founders of a pod outpost nobody has dug at
                : '; the dig stands at ' + Math.round(dug(op, t) / DIG_WORK * 100) + '% until a team goes down again.');
    return { ok: true, text: line };
  }

  /* ==== THE PORT UNDER THE PAD (2026-12-13) ===============================
   * Astra: "I will want the port itself but it will only have one landing
   * pad and be mostly for just mining crew to habitate in out of the
   * radiation of deep space."
   *
   * It is not one of stations.js's. A station there is a pad a tenth of a
   * kilometre across over a shaft and a town, with a market, a licence, a
   * weekly bill and ships of other people's calling; this has none of those
   * and every one would have had to be switched off again by hand, in every
   * reader that assumes a port has them. It is this outpost, finished, and
   * what the rest of the game gets is one body to steer at (portBody).
   *
   * THAT BODY IS IN sys.byId AND IN sys.rockPads, AND NOWHERE ELSE - not in
   * sys.bodies, not in sys.ports - for the reason the rock's own stand-in is
   * not (sim.js rockBody): those lists are walked by gravity, the traffic,
   * the mission boards and the generator's tests. It is made from the record
   * each time the system is, so there is nothing about it to save. */
  var PORT_WORDS = ['Haven', 'Hollow', 'Burrow', 'Lodge', 'Shelter', 'Refuge', 'Rest', 'Den'];
  var PAD_R = 0.020;                // km: RockShelf.SHELF_R, the floor it stands on
  function portNameFor(op) {
    var h = 0, k = op.star + '|' + op.body;
    for (var i = 0; i < k.length; i++) h = (Math.imul(h, 31) + k.charCodeAt(i)) | 0;
    return String(op.name).replace(/\s*\([^)]*\)/g, '').replace(/ rock (\d+)$/, ' $1') + ' ' + PORT_WORDS[(h >>> 4) % PORT_WORDS.length];
  }
  function portIdOf(op) { return 'rockpad|' + op.star + '|' + op.body; }
  function openRock(G, op, hooks) {
    op.port = op.id; op.portId = portIdOf(op); op.portName = portNameFor(op);
    if (G.sys && op.star === starOf(G)) refreshShelves(G, G.sys, G.t || 0);
    var line = 'The drilling team on ' + op.name + ' is through: ' + op.portName + ' is open. One landing pad that holds any ship of yours up to ' + Math.round(((global.Sim && global.Sim.PAD_MAX) || 0.055) * 1000) + ' m, ' +
               'and quarters under the rock, where your people live now.';
    if (hooks && hooks.say) hooks.say(line, 10);
    if (global.Journal && global.Journal.add) global.Journal.add(G, 'build', op.portName + ' opened on ' + op.name + ' - a pad and quarters of your own');
  }
  function portBody(sys, op, rock) {
    var b = sys.byId[op.portId];
    if (!b) {
      b = sys.byId[op.portId] = {
        id: op.portId, kind: 'station', type: 'station', typeName: 'Crew habitat',
        surface: true, rockPad: true, habitat: true, docking: false, player: true,
        radius: PAD_R, mass: 1e6, mu: 0, elevation: 0, color: '#ffd36b', market: null, faction: null, children: []
      };
    }
    var c = op.site.c;
    b.name = op.portName; b.parentBody = rock; b.outpost = op.id;
    b.lat = Math.asin(Math.max(-1, Math.min(1, c[2]))); b.lon = Math.atan2(c[1], c[0]);
    return b;
  }

  /* Two of your crew left to live at a rock's port (2026-12-13). The dig is
   * over, so nobody is posted to work there any more; but it is their place,
   * and a pilot who fetched everybody for a trip has to be able to bring
   * them home. Engineers first, as everything else here picks them. */
  function lodgeRefusal(G, sys, t) {
    var op = near(G, sys, t);
    if (!op || !op.rock || !op.port) return 'land on the pad first';
    if (teamAboardBooks(G, op).length) return 'your people are down there already';
    return presentCrew(G).length ? null : 'nobody aboard to leave here';
  }
  function lodge(G, sys, t) {
    var why = lodgeRefusal(G, sys, t);
    if (why) return { ok: false, why: why };
    var op = near(G, sys, t), who = foundersFrom(G);
    who.forEach(function (p) { p.out = 'outpost'; p.outpost = op.id; });
    return { ok: true, text: who.map(function (p) { return p.name; }).join(' and ') + (who.length === 1 ? ' stays' : ' stay') + ' at ' + op.portName + '.' };
  }

  /* The dig finishing opens the port - wherever you are, on the day. */
  function tickDig(G, t, hooks) {
    var n = 0;
    list(G).forEach(function (op) {
      if (op.port || !op.dig || !op.dig.paid) return;
      /* Out of stores: said once per stall, wherever you are. */
      var st0 = stallAt(op);
      if (t >= st0 && op.dig.stallSaid !== st0) {
        op.dig.stallSaid = st0;
        /* Nothing to run out of: setting the team down already said they wait. */
        if (st0 > op.dig.at && hooks && hooks.say) hooks.say('The dig on ' + op.name + ' has run out of alloys at ' +
          Math.floor(dug(op, t) / DIG_WORK * 100) + '%. The team waits for ' + storesNeeded(op, t) + ' t more.', 9);
      }
      var at = digDoneAt(op);
      if (t < at) return;
      if (op.rock) { openRock(G, op, hooks); n++; return; }
      var S = global.Stations;
      if (!S || !S.foundDug) return;
      var st = S.foundDug(G, op, at, { cost: DUG_COST });
      op.port = st.id; op.portId = S.portId(st); op.portName = st.name;
      n++;
      var line = 'The drilling team on ' + op.name + ' is through: ' + st.name + ' is open, a mining port of yours. ' +
                 'Your engineers wait there for you to fetch them.';
      if (hooks && hooks.say) hooks.say(line, 10);
    });
    return n;
  }

  /* ---- what a rock outpost's page and its mark say (screens.js) ---- */
  function digWords(op, t) {
    if (!standing(op, t)) return 'the outpost stands in ' + daysLeft(op.doneAt, t);
    if (op.port) return op.portName + ' is open';
    if (!op.dig || !op.dig.paid) return 'not started';
    var pct = Math.floor(dug(op, t) / DIG_WORK * 100), done = digDoneAt(op), sl = stallAt(op), n = (op.team || []).length;
    return !n ? pct + '%, nobody digging' : done < Infinity ? n + ' digging, ' + pct + '%, port in ' + daysLeft(done, t)
      : t >= sl ? pct + '%, STALLED - no alloys on site' : n + ' digging, ' + pct + '%, alloys out in ' + daysLeft(sl, t);
  }
  function siteWords(G, op, t) {
    if (!standing(op, t)) return 'not started';
    var p = levelled(op, t), C = Cl();
    if (p >= 1) return 'level';
    var pct = p > 0 ? ' - ' + Math.floor(p * 100) + '% done' : '';
    if (C && !C.claimFor(G, op.key, t)) return 'claim lapsed' + pct;
    if (!dronesOf(G, op).length) return 'needs a drone on this rock' + pct;
    var at = levelDoneAt(op);
    return 'levelling ' + Math.floor(p * 100) + '%, ' + (at < Infinity ? daysLeft(at, t) : 'the claim ends first');
  }
  function binsWords(G, op, t) {
    var C = Cl(), S = global.Survey, by = {}, out = [];
    dronesOf(G, op).forEach(function (d) { by[d.cid] = (by[d.cid] || 0) + C.hopper(G, d, t).tonnes; });
    Object.keys(by).forEach(function (cid) { if (by[cid] >= 1) out.push(Math.floor(by[cid]) + ' t of ' + ((S && S.NAMES[cid]) || cid).toLowerCase()); });
    return out.join(', ') || 'empty';
  }
  /* In two or three words, for the mark on the glass. */
  function shortStatus(G, op, t) {
    if (!standing(op, t)) return 'stands in ' + daysLeft(op.doneAt, t);
    if (op.port) return op.portName;
    return op.dig && op.dig.paid ? 'dig ' + Math.floor(dug(op, t) / DIG_WORK * 100) + '%' : 'site ' + siteWords(G, op, t);
  }

  /* What the scanner map and the SURVEY page say about one. */
  function statusLine(G, op, t) {
    if (!standing(op, t)) return 'outpost building - stands in ' + Math.max(1, Math.ceil((op.doneAt - t) / DAY)) + ' days';
    if (op.port) return op.portName + ' stands here - dug out of the outpost';
    var C = Cl(), tons = 0;
    dronesOf(G, op).forEach(function (d) { tons += C.hopper(G, d, t).tonnes; });
    var line = 'outpost standing - ' + Math.floor(tons) + ' t in the bins';
    if (op.dig && op.dig.paid) {
      var pct = Math.floor(dug(op, t) / DIG_WORK * 100), done = digDoneAt(op), sl = stallAt(op);
      var down = op.team && op.team.length;
      line += !down ? '  ·  dig ' + pct + '%, nobody down there'
        : done < Infinity ? '  ·  ' + op.team.length + ' digging, ' + pct + '%, port in ' + Math.max(1, Math.ceil((done - t) / DAY)) + ' days'
        : t >= sl ? '  ·  dig ' + pct + '%, STALLED - no alloys on site'
        : '  ·  ' + op.team.length + ' digging, ' + pct + '%, alloys out in ' + Math.max(1, Math.ceil((sl - t) / DAY)) + ' days';
    }
    if (op.dig && stores(op, t) !== Infinity) {
      var need = storesNeeded(op, t);
      if (need > 0 || stores(op, t) > 0) line += '  ·  ' + Math.floor(stores(op, t)) + ' t stores' + (need > 0 ? ', ' + Math.ceil(need) + ' t short' : '');
    }
    return line;
  }

  var Outposts = {
    OUTPOST_FEE: OUTPOST_FEE, OUTPOST_MIN_DRONES: OUTPOST_MIN_DRONES, OUTPOST_WORK: OUTPOST_WORK,
    OUTPOST_HOPPER: OUTPOST_HOPPER, OUTPOST_STRIP: OUTPOST_STRIP,
    list: list, onClaim: onClaim, onRock: onRock, forDrone: forDrone, dronesOf: dronesOf, bodyOf: bodyOf,
    portNameFor: portNameFor, portIdOf: portIdOf, lodge: lodge, lodgeRefusal: lodgeRefusal,
    occupied: occupied, sweepRocks: sweepRocks,
    LEVEL_T: LEVEL_T, levelled: levelled, levelDoneAt: levelDoneAt, tickLevel: tickLevel, refreshShelves: refreshShelves,
    ROCK_MIN: ROCK_MIN, footRefusal: footRefusal, foundOnFoot: foundOnFoot, standing: standing, standingOn: standingOn, dronesOn: dronesOn,
    daysFor: daysFor, capFor: capFor, refusal: refusal, order: order, groundPos: groundPos,
    near: near, collectAll: collectAll, collectRefusal: collectRefusal,
    digWords: digWords, siteWords: siteWords, binsWords: binsWords, shortStatus: shortStatus, tick: tick, statusLine: statusLine,
    DIG_WORK: DIG_WORK, DIG_PER: DIG_PER, DIG_PER_RATING: DIG_PER_RATING, DUG_COST: DUG_COST,
    DIG_STORES: DIG_STORES, STORE_GOOD: STORE_GOOD, STORE_PER_WORK: STORE_PER_WORK, STORE_CONTRACT: STORE_CONTRACT,
    stores: stores, storesNeeded: storesNeeded, stallAt: stallAt, contractPrice: contractPrice,
    unloadRefusal: unloadRefusal, unloadStores: unloadStores, contractRefusal: contractRefusal, contractStores: contractStores,
    engRate: engRate, teamRate: teamRate, dug: dug, digDoneAt: digDoneAt, engineersAboard: engineersAboard,
    postRefusal: postRefusal, postTeam: postTeam, recallRefusal: recallRefusal, recallTeam: recallTeam,
    tickDig: tickDig, teamAboardBooks: teamAboardBooks,
    POD_MIN_GRADE: POD_MIN_GRADE, POD_CREW: POD_CREW, POD_BUILD_DAYS: POD_BUILD_DAYS, POD_CREW_FUEL: POD_CREW_FUEL,
    foundRefusal: foundRefusal, found: found, engineersFor: engineersFor
  };
  global.Outposts = Outposts;
  if (typeof module !== 'undefined' && module.exports) module.exports = Outposts;
})(typeof window !== 'undefined' ? window : globalThis);
