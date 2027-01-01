/* claims.js — mining claims and the drones that work them.
 *
 * Rung 2 of the mining ladder (claude/mining-and-survey.md). Agreed with
 * Astra, 2026-10-15: "drones need a claim, not a license. Stations need a
 * license." So:
 *
 *   A CLAIM is filed at any desk in the system, with the Mining Guild, on a
 *   world you have surveyed - at least a quarter of it, because the Guild
 *   files claims on ground somebody has looked at. It says whose ground it
 *   is, for a year, and can be renewed.
 *
 *   A DRONE is bought at a desk, carried, and set down by LANDING on your
 *   claim (N). It digs the richest thing the survey found under it. It is a
 *   timetable entry, not an agent: what is in its hopper is a pure function
 *   of the clock - the deposit's grade times a dig rate since it was last
 *   emptied, capped by the hopper - so nothing ticks, nothing drifts, and
 *   skipping six months gives the right answer.
 *
 *   STRIPPING is read off the system, not invented: a drone left alone is
 *   emptied by somebody else at a rate set by the system's crime score.
 *   The times it happens are fixed the moment it is set down (hashed off
 *   the drone's id), so they are the same however you get there.
 *
 *   Every tonne collected goes into G.extracted, so a fresh survey of a
 *   worked claim shows it.
 *
 * Balance (the doc's rule: a drone pays well under an active run): a rich
 * rare-metal claim fills a 30 t hopper in about three months, about 19k
 * of metal; ordinary ore, a few thousand. A milfuel run clears 30-72k.
 */
(function (global) {
  'use strict';

  var CLAIM_FEE = 1200;            // cr, per year
  var CLAIM_DAYS = 365;
  var CLAIM_MIN_COV = 0.25;        // of the world surveyed before the Guild files it
  var DRONE_PRICE = 9500;
  var DRONE_MAX = 2;               // carried at once
  var DRONE_RATE = 0.45;           // t/day per unit of grade
  var HOPPER = 30;                 // t
  var NEAR_KM = 40;                // close enough to service a drone from the ground
  var DAY = 86400;

  function Sv() { return global.Survey; }
  function keyOf(G, bodyId) { return ((G.here && G.here.id) || 'sys') + ':' + bodyId; }

  /* ---- claims ------------------------------------------------------------ */
  function claimFor(G, key, t) {
    var c = G.claims && G.claims[key];
    return (c && t <= c.until) ? c : null;
  }
  function claimable(G, sys, body, t) {
    /* A BELT IS CLAIMABLE TOO (2026-12-12, Astra: "require a claim on the
     * belt"). A drone can stand on a rock now, a rock belongs to a belt, and
     * one claim covers every rock in it. Same fee, same year, same survey
     * bar - a belt's coverage is fields mapped over fields (survey.js), and
     * its key here is the one the mining laser already books tonnes under,
     * so the claim, the survey and the ledger are one record's three faces. */
    var claimKind = body && (body.kind === 'planet' || body.kind === 'moon' || body.kind === 'belt' || body.kind === 'trojan');
    if (!claimKind) return { ok: false, why: 'lock a planet, a moon or a belt' };
    var key = keyOf(G, body.id);
    var rec = G.surveys && G.surveys[key];
    if (!rec || rec.cov < CLAIM_MIN_COV) {
      return { ok: false, why: 'survey at least ' + Math.round(CLAIM_MIN_COV * 100) + '% of ' + body.name + ' first' };
    }
    var live = claimFor(G, key, t);
    return { ok: true, key: key, fee: CLAIM_FEE, renew: !!live,
             why: live ? 'renew to ' + Math.round((live.until + CLAIM_DAYS * DAY - t) / DAY) + ' days' : null };
  }
  function fileClaim(G, sys, body, t) {
    var c = claimable(G, sys, body, t);
    if (!c.ok) return c;
    if (!G.ship || G.ship.credits < CLAIM_FEE) return { ok: false, why: 'the fee is ' + CLAIM_FEE + ' cr' };
    G.ship.credits -= CLAIM_FEE;
    G.claims = G.claims || {};
    var prev = claimFor(G, c.key, t);
    /* Refiling a LAPSED claim: drones there dug nothing in the gap, so
     * settle each at what it held when the old claim ran out. */
    if (!prev && G.claims[c.key]) {
      (G.drones || []).forEach(function (d) {
        if (d.key !== c.key) return;
        d.base = hopper(G, d, t).tonnes; d.baseT = t;
      });
    }
    G.claims[c.key] = { key: c.key, star: (G.here && G.here.id) || null, body: body.id, name: body.name,
                        t: prev ? prev.t : t, until: (prev ? prev.until : t) + CLAIM_DAYS * DAY };
    return { ok: true, claim: G.claims[c.key], renewed: !!prev };
  }

  /* The belt a rock (sim.js rockBody) belongs to, or null for anything else. */
  function beltOf(sys, body) {
    var id = body && body.rockRef && body.rockRef.beltId, out = null;
    if (!id || !sys) return null;
    (sys.belts || []).forEach(function (b) { if (b.id === id) out = b; });
    return out;
  }

  /* ---- drones ------------------------------------------------------------ */
  function hash01(s) { return Sv() ? Sv().hash01(s) : 0.5; }
  /* When a drone on this claim may next dig: now, unless its drones are
   * building an outpost, in which case the day it stands (outposts.js). */
  function resumeAt(G, key, t) {
    var Op = global.Outposts, op = Op && Op.onClaim ? Op.onClaim(G, key) : null;
    return op && t < op.doneAt ? op.doneAt : t;
  }
  /* The same for a drone already down: ITS outpost, which on a rock is the
   * rock's and not the claim's. Emptied during the five days by the old
   * question it went straight back to digging, and never got the bins. */
  function resumeFor(G, d, t) {
    var Op = global.Outposts, op = Op && Op.forDrone ? Op.forDrone(G, d) : null;
    return op && t < op.doneAt ? op.doneAt : t;
  }
  /* A drone set down on a claim with an outpost on it is guarded by it. */
  function droneStrip(G, key, sys) {
    var Op = global.Outposts, op = Op && Op.onClaim ? Op.onClaim(G, key) : null;
    return stripRate(sys) * (op ? Op.OUTPOST_STRIP : 1);
  }

  /* Strips per day, off the system's crime score (0..100). */
  function stripRate(sys) {
    var c = (sys && sys.crimeScore !== undefined) ? sys.crimeScore : 40;
    var k = Math.max(0, Math.min(100, c)) / 100;
    return 0.002 + k * k * 0.03;
  }
  /* The strip times after `from`, closed form: an exponential gap per strip,
   * each drawn from the drone's own hash. The last one at or before `t`. */
  function lastStripBefore(d, t) {
    var lam = d.stripRate || 0.005;
    var s = d.t0, k = 0, last = null;
    while (k < 2000) {
      var u = Math.max(1e-9, hash01(d.id + ':strip:' + k));
      s += (-Math.log(u) / lam) * DAY;
      if (s > t) break;
      last = s; k++;
    }
    return last;
  }

  /* What is in the hopper at time t, and why. */
  function hopper(G, d, t) {
    var claim = claimFor(G, d.key, Math.min(t, d.baseT)) || (G.claims && G.claims[d.key]);
    var until = claim ? claim.until : d.baseT;
    var tEff = Math.min(t, until);
    var rate = DRONE_RATE * d.grade / DAY;
    /* A lapsed claim stops the digging, not the thieves. */
    var s = lastStripBefore(d, t), level, stripped = false;
    if (s !== null && s > d.baseT) { level = rate * Math.max(0, tEff - s); stripped = true; }
    else level = (d.base || 0) + rate * Math.max(0, tEff - d.baseT);
    /* A drone feeding an outpost's bins holds more (outposts.js). */
    var cap = global.Outposts && global.Outposts.capFor ? global.Outposts.capFor(G, d) : HOPPER;
    return { tonnes: Math.min(cap, level), cid: d.cid, stripped: stripped, strippedAt: stripped ? s : null,
             lapsed: t > until, full: level >= cap, cap: cap };
  }

  function landedWorld(G, sys) {
    var s = G.ship;
    if (!s || !s.landed || s.crashed || !s.landedAt) return null;
    return sys.byId[s.landedAt.body] || null;
  }
  function dronesNear(G, sys, t) {
    var out = [], V = global.V, s = G.ship, Sim = global.Sim;
    (G.drones || []).forEach(function (d) {
      if (d.star !== ((G.here && G.here.id) || 'sys')) return;
      /* IN A FIELD, "BESIDE YOU" IS "ON YOUR ROCK" (2026-12-12, the branch
       * review). NEAR_KM is forty kilometres, sized for a world, where it
       * is a walk; in the mining start's field 28 of the 96 landable rocks
       * are inside it of rock 42. Run as written: plant on 42, set down on
       * rock 2 thirteen kilometres off, N - "hopper empty", nothing
       * planted, and Shift+N fetched 42's drone across open space. A rock
       * drone is beside her only when she stands on its rock, and standing
       * on a rock nothing on a world is. */
      var onRock = s.landed && s.landedOn && s.landedOn.rockRef ? s.landedOn.id : null;
      if ((d.rock || onRock) && d.body !== onRock) return;
      var b = bodyOf(sys, d);
      if (!b || !Sim) return;
      var hs = Sim.bodyState(b, sys, t);
      /* The drone's ground point, riding the world's spin like a pad. */
      var p = V.add(hs.pos, Sim.surfaceOffset(b, d.at, t).pos);
      if (V.dist(p, s.pos) <= NEAR_KM) out.push(d);
    });
    return out;
  }

  /* THE BODY A DRONE STANDS ON (2026-12-12). A world is in sys.byId from
   * the day the system is generated. A rock is there only once something
   * has asked for its stand-in (sim.js rockBody), and a drone left on one
   * outlives the visit that made it: a save loaded tomorrow has the drone
   * and no stand-in. So a rock drone carries which rock (`rock`), and
   * every lookup goes through here. */
  function bodyOf(sys, d) {
    if (!sys || !d) return null;
    var b = sys.byId && sys.byId[d.body];
    if (!b && d.rock && global.Sim && global.Sim.rockBody) b = global.Sim.rockBody(sys, d.body);
    return b || null;
  }

  /* A DRONE ON A ROCK (2026-12-12, Astra: "make drones work on asteroids
   * as well as planets"). The same record and the same hopper as a world's
   * drone; three things differ and each is a rock being a rock.
   *
   * THE CLAIM IS THE BELT'S, since that is what the Guild files and what
   * the mining laser books to: a drone on any rock of a claimed belt digs.
   *
   * WHAT IT DIGS IS THE ROCK'S LOOK, AT THE BELT'S GRADE. A world's drone
   * reads the ground map under it. A rock has no map; it has a kind (metal,
   * stone, ice), and the laser's LEAN table already says what each kind
   * favours. That table picks the commodity. It does NOT multiply the
   * rate: LEAN runs up to 4, and a drone that dug rare metals at three
   * times what the survey says the belt holds would out-earn every world
   * in the system for the price of a grav-drive.
   *
   * NO ROCK RUNS OUT. A hundred-metre rock is millions of tonnes and a
   * drone digs under half a tonne a day; the belt's own total, in
   * G.extracted, is the depletion there is. */
  function deployRock(G, sys, t, rock, at) {
    var S = Sv(), belt = beltOf(sys, rock);
    if (!S || !belt) return { ok: false, why: 'nothing here a drone can dig' };
    var key = keyOf(G, belt.id);
    if (!claimFor(G, key, t)) return { ok: false, why: 'no live claim on ' + belt.name + ' - file one at any desk' };
    if (!(G.ship.drones > 0)) return { ok: false, why: 'no drones aboard - the desk sells them' };
    /* The site an outpost here keeps for its pad (outposts.js pickSite). */
    var Oq = global.Outposts, oq = Oq && Oq.onRock ? Oq.onRock(G, rock.id) : null, sp = at || G.ship.landedAt;
    if (oq && oq.site && sp && global.RockShelf &&
        global.RockShelf.within(oq.site, Math.cos(sp.lat) * Math.cos(sp.lon), Math.cos(sp.lat) * Math.sin(sp.lon), Math.sin(sp.lat)) &&
        Math.cos(sp.lat) * Math.cos(sp.lon) * oq.site.c[0] + Math.cos(sp.lat) * Math.sin(sp.lon) * oq.site.c[1] + Math.sin(sp.lat) * oq.site.c[2] > 0) {
      return { ok: false, why: 'that ground is kept for the pad - plant it clear of the site' };
    }
    var rec = G.surveys && G.surveys[key];
    var rows = S.remaining(G, key, S.deposits(belt, sys)).filter(function (r) {
      return r.cid !== 'hydrogen' && (r.tonnes > 0 || !isFinite(r.tonnes)) && r.grade > 0 && S.readable(rec, r.cid);
    });
    if (!rows.length) return { ok: false, why: 'nothing your survey has read here that a drone can dig' };
    var Mn = global.Mining, Eco = global.Economy, kind = rock.rockRef.kind;
    var lean = (Mn && Mn.LEAN && (Mn.LEAN[kind] || Mn.LEAN.stone)) || {};
    function worth(r) { return r.grade * (lean[r.cid] || 0.2) * (Eco && Eco.BY_ID[r.cid] ? Eco.BY_ID[r.cid].base : 1); }
    rows.sort(function (a, b) { return worth(b) - worth(a); });
    var best = rows[0], rr = rock.rockRef;
    G.drones = G.drones || [];
    var d = { id: 'drone-' + key + '-' + Math.round(t), key: key, star: (G.here && G.here.id) || 'sys',
              body: rock.id, name: rock.name, rock: { beltId: rr.beltId, fieldId: rr.fieldId, i: rr.i },
              at: { lat: (at || G.ship.landedAt).lat, lon: (at || G.ship.landedAt).lon, elevation: 0 },
              cid: best.cid, grade: best.grade, t0: t, baseT: t, base: 0, stripRate: stripRate(sys) };
    /* On a rock with an outpost: it waits for one still going up, and is
     * watched by it, exactly as resumeAt and droneStrip have it on a world. */
    var Op = global.Outposts, op = Op && Op.onRock ? Op.onRock(G, rock.id) : null;
    if (op) { d.baseT = Math.max(t, op.doneAt); d.stripRate *= Op.OUTPOST_STRIP; }
    /* Two planted in the same second, on foot, are two drones. */
    while (G.drones.some(function (o) { return o.id === d.id; })) d.id += 'b';
    G.drones.push(d);
    G.ship.drones -= 1;
    if (G.ship.hotDrones > 0) G.ship.hotDrones -= 1;
    return { ok: true, drone: d, text: 'Drone down on ' + rock.name + ' - digging ' + best.name.toLowerCase() +
             ' (' + S.gradeWord(best.grade).toLowerCase() + ' belt, a ' + kind + ' rock)' };
  }
  /* Rock drones whose rock is no longer there: cut away to nothing, or
   * torpedoed (mining.js isGone). Removed, and one line each to say so -
   * a drone that silently stops appearing is a bug report. */
  function sweepRocks(G, sys, t) {
    var Mn = global.Mining, out = [];
    if (!Mn || !Mn.isGone || !G.drones || !G.drones.length) return out;
    var here = (G.here && G.here.id) || 'sys';
    G.drones = G.drones.filter(function (d) {
      if (!d.rock || d.star !== here || !Mn.isGone(G, { id: d.body })) return true;
      var fname = null;
      (sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === d.rock.fieldId) fname = f.name; }); });
      out.push('Drone lost with its rock in ' + (fname || d.name));
      return false;
    });
    return out;
  }

  /* N ON FOOT, out on a rock (2026-12-13): what is at your feet, and not
   * what is anywhere on the rock. From the seat "beside you" is the whole
   * rock, because the ship cannot go and stand next to each drone; a walker
   * can, and has to be able to plant a second one on the far side. */
  var FEET_KM = 0.015;
  function atFeet(G, sys, t, world, at) {
    var V = global.V, Sim = global.Sim;
    function groundAt(a) { return Sim.surfaceOffset(world, { lat: a.lat, lon: a.lon, elevation: 0 }, t).pos; }
    var me = groundAt(at), best = null, bd = FEET_KM;
    (G.drones || []).forEach(function (d) {
      if (d.body !== world.id || d.star !== ((G.here && G.here.id) || 'sys')) return;
      var r = V.dist(groundAt(d.at), me);
      if (r <= bd) { bd = r; best = d; }
    });
    return best;
  }

  /* THE BEST GROUND YOU HAVE READ ON A WORLD (2026-12-31), as the drone
   * reckons it: the grade under the cell times what that ore fetches. For
   * the crewed pod the ground has to be RICH in it as well, since that is
   * what the Guild will found on. A cell, or -1. A walk over the whole map,
   * so for a key press and never for a frame. */
  function bestCell(G, sys, world, minGrade) {
    var S = Sv(), Eco = global.Economy, rec = world && G.surveys && G.surveys[keyOf(G, world.id)];
    var m = rec && S.groundMap && S.groundMap(world, sys), best = -1, bw = 0;
    if (!m) return -1;
    S.remaining(G, keyOf(G, world.id), S.deposits(world, sys)).forEach(function (r) {
      if (r.cid === 'hydrogen' || !(r.tonnes > 0 || !isFinite(r.tonnes)) || !S.readable(rec, r.cid)) return;
      var a = m.grade[r.cid], base = Eco && Eco.BY_ID[r.cid] ? Eco.BY_ID[r.cid].base : 1;
      if (!a) return;
      var cls = S.classOf(r.cid), read = S.cellsOf(rec, cls >= 3 ? 'cells2' : cls === 2 ? 'cellsF' : 'cells');
      for (var i = 0; i < a.length; i++) if (read[i] && a[i] >= (minGrade || 0) && a[i] * base > bw) { bw = a[i] * base; best = i; }
    });
    return best;
  }
  /* The world a pod can go down to from here: the one she is inside the
   * scanner's range of, the nearest if several, and one you hold first. */
  function podWorld(G, sys, t) {
    var S = Sv(), V = global.V, Sim = global.Sim, best = null, bd = Infinity;
    if (!S || !Sim || !V || !G.ship || G.ship.landed || G.ship.docked) return null;
    (sys.bodies || []).forEach(function (b) {
      if (b.kind !== 'planet' && b.kind !== 'moon') return;
      var d = V.dist(Sim.bodyPosition(b, sys, t), G.ship.pos) / b.radius;
      if (!(d < S.RANGE_R)) return;
      if (claimFor(G, keyOf(G, b.id), t)) d -= S.RANGE_R;
      if (d < bd) { bd = d; best = b; }
    });
    return best;
  }
  /* N AND SHIFT+N FROM ORBIT (2026-12-31). Both pods have gone down from
   * orbit since the twelfth, and only by way of the survey map: open it, pin
   * a cell, press D or E, and hold Shift if you meant now. The keys that
   * plant a drone on the ground said "land on your claim first" to somebody
   * in orbit over their own claim with one in the racks. So the same keys do
   * it from up here, on the best ground your survey has read; the map is
   * still there to choose other ground, or to set a pip. Every refusal is
   * deployAt's or found's own. */
  function orbitDrop(G, sys, t, crewed) {
    var world = podWorld(G, sys, t), Op = global.Outposts, S = Sv();
    if (!world) return { ok: false, why: 'land on your claim, or orbit it within ' + S.RANGE_R + ' radii' };
    if (!claimFor(G, keyOf(G, world.id), t)) return { ok: false, why: 'no live claim on ' + world.name + ' - file one at any desk' };
    if (!crewed && !(G.ship.drones > 0)) return { ok: false, why: 'no drones aboard - the desk sells them' };
    if (crewed && !(G.ship.crewPods > 0)) return { ok: false, why: 'no crewed pod aboard - the Guild desk sells them' };
    var cell = bestCell(G, sys, world, crewed && Op ? Op.POD_MIN_GRADE : 0);
    if (cell < 0) {
      return { ok: false, why: crewed ? 'no rich ground read on ' + world.name + ' yet - a station wants rich ground, so map more of it'
                                      : 'nothing your survey has read on ' + world.name + ' that a drone can dig' };
    }
    return crewed ? Op.found(G, sys, t, world, cell) : deployAt(G, sys, t, world, cell);
  }

  /* N, on the ground: collect from a drone beside you, else set one down.
   * In orbit, drop one in a pod (orbitDrop).
   * `at` { lat, lon } is where you are standing, when you are out on foot. */
  function act(G, sys, t, at) {
    var world = landedWorld(G, sys);
    if (!world) return G.ship.docked ? { ok: false, why: 'undock first, then land on your claim or orbit it' } : orbitDrop(G, sys, t, false);
    if (at && world.rockRef) {
      var mine = atFeet(G, sys, t, world, at);
      return mine ? collect(G, sys, t, mine) : deployRock(G, sys, t, world, at);
    }
    /* At an outpost, the whole claim at once (outposts.js). */
    var Op = global.Outposts, op = Op && Op.near ? Op.near(G, sys, t) : null;
    /* (With no drone on its rock there is nothing to collect: N plants one.) */
    if (op && Op.standing(op, t) && !(op.rock && !Op.dronesOf(G, op).length)) return Op.collectAll(G, sys, t, op);
    var near = dronesNear(G, sys, t);
    if (near.length) return collect(G, sys, t, near[0]);
    /* Somebody else's, beside you: that is theft, and N does it. */
    var theirs = npcNear(G, sys, t);
    if (theirs.length) return steal(G, sys, t, theirs[0]);
    if (world.rockRef) return deployRock(G, sys, t, world);
    return deploy(G, sys, t, world);
  }

  function deploy(G, sys, t, world) {
    var key = keyOf(G, world.id);
    if (!claimFor(G, key, t)) return { ok: false, why: 'no live claim on ' + world.name + ' - file one at any desk' };
    if (!(G.ship.drones > 0)) return { ok: false, why: 'no drones aboard - the desk sells them' };
    var rows = Sv().remaining(G, key, Sv().deposits(world, sys)).filter(function (r) {
      return r.cid !== 'hydrogen' && (r.tonnes > 0 || !isFinite(r.tonnes)) &&
             Sv().readable(G.surveys && G.surveys[key], r.cid);
    });
    /* A drone digs what your survey has READ: it cannot be pointed at
     * fissiles nobody here has seen. */
    if (!rows.length) return { ok: false, why: 'nothing your survey has read here that a drone can dig' };
    /* WHERE IT STANDS DECIDES WHAT IT DIGS (2026-10-25). Deposits are
     * somewhere now (Survey.groundMap): a drone works the ground under it,
     * at that ground's grade, not the world's best. */
    var S = Sv(), cell = S.cellOfLatLon ? S.cellOfLatLon(G.ship.landedAt.lat, G.ship.landedAt.lon) : -1;
    if (cell >= 0 && S.groundMap && S.groundMap(world, sys)) {
      rows = rows.map(function (r) {
        return { cid: r.cid, name: r.name, tonnes: r.tonnes, grade: S.localGrade(world, sys, r.cid, cell) };
      });
    }
    var Eco = global.Economy;
    rows.sort(function (a, b) {
      var va = a.grade * (Eco && Eco.BY_ID[a.cid] ? Eco.BY_ID[a.cid].base : 1);
      var vb = b.grade * (Eco && Eco.BY_ID[b.cid] ? Eco.BY_ID[b.cid].base : 1);
      return vb - va;
    });
    var best = rows[0];
    G.drones = G.drones || [];
    var id = 'drone-' + key + '-' + Math.round(t);
    var d = { id: id, key: key, star: (G.here && G.here.id) || 'sys', body: world.id, name: world.name,
              at: { lat: G.ship.landedAt.lat, lon: G.ship.landedAt.lon, elevation: 0 },
              cid: best.cid, grade: best.grade, t0: t, baseT: resumeAt(G, key, t), base: 0, stripRate: droneStrip(G, key, sys) };
    G.drones.push(d);
    G.ship.drones -= 1;
    /* A stolen drone set down on your own claim is yours now. */
    if (G.ship.hotDrones > 0) G.ship.hotDrones -= 1;
    return { ok: true, drone: d, text: 'Drone down on ' + world.name + ' - digging ' + best.name.toLowerCase() +
             ' (' + Sv().gradeWord(best.grade).toLowerCase() + ' ground here)' +
             (best.grade < 0.1 ? ' - the survey map shows where it is richer' : '') };
  }

  /* ---- a drone dropped on a cell you picked off the scanner map ---------
   * Rung 2 used to put a drone only where the ship was standing, which made
   * the survey map a thing you read and then flew to. From the scanner
   * screen you can point at any cell your survey has READ and put a drone
   * there: landed on that world it walks over, and from orbit it goes down
   * in a pod, which costs a little reaction mass for the de-orbit burn. It
   * still digs what is under IT, at that ground's grade, and you still have
   * to land beside it to empty the hopper - this moves where a drone can be
   * put, not what it is worth. */
  var POD_FUEL = 0.3;              // t of reaction mass, for the de-orbit burn
  /* `opts.own` (2026-12-12): the digger is the pod's own, not one off the
   * racks - the crewed pod (outposts.js found) carries one. It asks for no
   * drone aboard and takes none, and burns `opts.fuel` for a heavier pod. */
  function deployAt(G, sys, t, world, cell, opts) {
    opts = opts || {};
    var podFuel = opts.fuel != null ? opts.fuel : POD_FUEL;
    var S = Sv(), V = global.V, Sim = global.Sim;
    if (!S || !world || !(cell >= 0)) return { ok: false, why: 'no ground picked' };
    var key = keyOf(G, world.id);
    if (!claimFor(G, key, t)) return { ok: false, why: 'no live claim on ' + world.name + ' - file one at any desk' };
    if (!opts.own && !(G.ship.drones > 0)) return { ok: false, why: 'no drones aboard - the desk sells them' };
    var rec = G.surveys && G.surveys[key];
    if (!rec || !S.cellsOf(rec)[cell]) return { ok: false, why: 'that ground is not mapped - fly over it first' };
    /* Landed on this world, or in orbit about it. Anywhere else there is
     * nothing to drop a pod from. */
    var landed = landedWorld(G, sys) === world;
    var pod = false;
    if (!landed) {
      if (!Sim || !V) return { ok: false, why: 'land on your claim, or orbit it' };
      var d0 = V.dist(Sim.bodyPosition(world, sys, t), G.ship.pos);
      if (!(d0 < world.radius * S.RANGE_R)) {
        return { ok: false, why: 'too far from ' + world.name + ' - orbit within ' + S.RANGE_R + ' radii, or land' };
      }
      if (!(G.ship.thrusterFuel >= podFuel)) {
        return { ok: false, why: 'not enough reaction mass for the pod burn (' + podFuel.toFixed(1) + ' t)' };
      }
      pod = true;
    }
    /* What is under THAT cell, out of what your instruments have read. */
    var rows = S.remaining(G, key, S.deposits(world, sys)).filter(function (r) {
      return r.cid !== 'hydrogen' && (r.tonnes > 0 || !isFinite(r.tonnes)) && S.readable(rec, r.cid);
    });
    if (!rows.length) return { ok: false, why: 'nothing your survey has read here that a drone can dig' };
    if (S.groundMap && S.groundMap(world, sys)) {
      rows = rows.map(function (r) {
        return { cid: r.cid, name: r.name, tonnes: r.tonnes, grade: S.localGrade(world, sys, r.cid, cell) };
      });
    }
    var Eco = global.Economy;
    rows.sort(function (a, b) {
      var va = a.grade * (Eco && Eco.BY_ID[a.cid] ? Eco.BY_ID[a.cid].base : 1);
      var vb = b.grade * (Eco && Eco.BY_ID[b.cid] ? Eco.BY_ID[b.cid].base : 1);
      return vb - va;
    });
    var best = rows[0];
    if (!(best.grade > 0)) return { ok: false, why: 'bare rock there - pick ground the map has coloured' };
    var la = Math.floor(cell / S.LON_BINS), lo = cell % S.LON_BINS;
    var lat = -Math.PI / 2 + (la + 0.5) * Math.PI / S.LAT_BINS;
    var lon = (lo + 0.5) * 2 * Math.PI / S.LON_BINS;
    G.drones = G.drones || [];
    var d = { id: 'drone-' + key + '-' + Math.round(t), key: key, star: (G.here && G.here.id) || 'sys',
              body: world.id, name: world.name, at: { lat: lat, lon: lon, elevation: 0 },
              cid: best.cid, grade: best.grade, t0: t, baseT: resumeAt(G, key, t), base: 0, stripRate: droneStrip(G, key, sys) };
    if (opts.dry) return { ok: true, dry: true, best: best };
    G.drones.push(d);
    if (!opts.own) {
      G.ship.drones -= 1;
      if (G.ship.hotDrones > 0) G.ship.hotDrones -= 1;
    }
    if (pod) G.ship.thrusterFuel = Math.max(0, G.ship.thrusterFuel - podFuel);
    return { ok: true, drone: d, cell: cell,
             text: (pod ? 'Pod away - drone down on ' : 'Drone down on ') + world.name +
                   ' at X' + lo + ' Y' + (la - 90 >= 0 ? '+' : '') + Math.round(la - 89.5) +
                   ' - digging ' + best.name.toLowerCase() +
                   ' (' + S.gradeWord(best.grade).toLowerCase() + ' ground there)' +
                   (pod ? ', ' + podFuel.toFixed(1) + ' t of reaction mass spent' : '') };
  }

  /* ---- DROP PIPS (2026-12-12) ----------------------------------------------
   * Astra: "I want a drone deploy on X/Y co-ordinates for the flat map and
   * polar ones for the spherical one as a placeable pip that will release
   * the drone next time the ship orbits just behind it" - offered beside a
   * landing computer, "so we don't have people getting mad when they don't
   * slow down or enter a safe glide slope". The point of both is the same:
   * planting a drone should not need a landing a new pilot will get wrong.
   *
   * A PIP IS A PROMISE, NOT A DROP. deployAt (above) drops at once from
   * anywhere inside the scanner's range, which is still there on Shift. A
   * pip waits: it sits on a read cell of a claimed world, and the pod goes
   * by itself on the pass that carries the ship over it.
   *
   * RELEASED AT CLOSEST APPROACH. Each frame the arc over the ground from
   * the point under the ship to the pip is measured; while it shrinks she
   * is coming up on it, and the frame it stops shrinking she has just gone
   * by - "just behind it". If that closest arc is within PIP_CROSS the pod
   * can cover the cross-range and comes down ON the pip, through deployAt
   * itself, so a pip can never do anything the instant drop would refuse.
   *
   * A PASS TOO WIDE DROPS NOTHING AND SAYS SO ONCE. Under a polar orbit
   * the world turns the pip toward the track a little each pass, and a
   * line every ninety minutes saying "not yet" is a nag; the first miss
   * says how far and which way, and the pip waits quietly after that. An
   * orbit that can NEVER reach the pip's latitude is another matter, and
   * is told at placement, when the pilot can still do something about it.
   *
   * THE TRACK IS WALKED, NOT SAMPLED. At warp a frame is minutes of orbit
   * and closest approach falls between two of them, so each frame's arc of
   * orbit is cut into steps of PIP_STEP degrees and each step judged. */
  var PIP_CROSS = 15;              // degrees of ground a pod can cover sideways
  var PIP_STEP = 2;                // degrees of orbit per judged step
  var DEG = 180 / Math.PI;
  var pipTrack = {};               // pip id -> { prev, min, minLat, minLon, done } for the pass in hand; never saved
  var shipTrack = null;            // { body, star, rel, t } - where she was last frame, about that world
  function arcDeg(lat1, lon1, lat2, lon2) {
    var c = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon1 - lon2);
    return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
  }
  function cellLatLon(cell) {
    var S = Sv(), la = Math.floor(cell / S.LON_BINS), lo = cell % S.LON_BINS;
    return { lat: -Math.PI / 2 + (la + 0.5) * Math.PI / S.LAT_BINS, lon: (lo + 0.5) * 2 * Math.PI / S.LON_BINS, la: la, lo: lo };
  }
  /* A pip's name in the terms of the map it is on: X/Y on the flat map,
   * latitude and longitude on the globe. */
  function pipLabel(cell, globe) {
    var c = cellLatLon(cell);
    if (!globe) return 'X' + c.lo + ' Y' + (c.la - 90 >= 0 ? '+' : '') + Math.round(c.la - 89.5);
    var la = c.lat * DEG, lo = c.lon * DEG; if (lo > 180) lo -= 360;
    return Math.abs(la).toFixed(0) + '\u00b0 ' + (la >= 0 ? 'N' : 'S') + '  ' + Math.abs(lo).toFixed(0) + '\u00b0 ' + (lo >= 0 ? 'E' : 'W');
  }
  /* `opts.crewed` (2026-12-12): the pip is for the crewed pod, which founds
   * an outpost where it comes down (outposts.js found). It is counted
   * against the pod aboard, not the drones, and everything the founding
   * would refuse that does not depend on where the ship is - poor ground,
   * too few crew - is refused HERE, when the pip is set, and not an orbit
   * later when the pilot has stopped looking. */
  function placePip(G, sys, t, world, cell, opts) {
    var crewed = !!(opts && opts.crewed), Op = global.Outposts;
    var S = Sv(), Sim = global.Sim, V = global.V;
    if (!S || !world || !(cell >= 0)) return { ok: false, why: 'no ground picked' };
    var key = keyOf(G, world.id), star = (G.here && G.here.id) || 'sys';
    G.pips = G.pips || [];
    for (var i = 0; i < G.pips.length; i++) {
      if (G.pips[i].key === key && G.pips[i].cell === cell) {
        delete pipTrack[G.pips[i].id];
        G.pips.splice(i, 1);
        return { ok: true, cleared: true, text: 'Pip cleared' };
      }
    }
    if (!claimFor(G, key, t)) return { ok: false, why: 'no live claim on ' + world.name + ' - file one at any desk' };
    var rec = G.surveys && G.surveys[key];
    if (!rec || !S.cellsOf(rec)[cell]) return { ok: false, why: 'that ground is not mapped - fly over it first' };
    var nCrewed = G.pips.filter(function (p) { return p.crewed; }).length;
    if (crewed) {
      if (!Op || !Op.foundRefusal) return { ok: false, why: 'no Guild here' };
      if (nCrewed >= (G.ship.crewPods || 0)) return { ok: false, why: 'no crewed pod aboard to send there - the Guild desk sells them' };
      var whyNot = Op.foundRefusal(G, sys, t, world, cell, { placing: true });
      if (whyNot) return { ok: false, why: whyNot };
    } else if (G.pips.length - nCrewed >= (G.ship.drones || 0)) return { ok: false, why: 'no drone aboard to drop there' };
    var c = cellLatLon(cell);
    var pip = { id: 'pip-' + key + '-' + cell + '-' + Math.round(t), key: key, star: star, body: world.id, cell: cell, lat: c.lat, lon: c.lon };
    if (crewed) pip.crewed = true;
    G.pips.push(pip);
    /* A new pip is judged from where she is NOW (the branch review): the
     * flight frame only steps the pips while there are any, so "where she
     * was last frame" can be the frame the last pip went, half an orbit
     * ago, and the arc from there to here was read as flown - the pod
     * dropped at once on a pip 72 degrees behind her, or it was called
     * missed and the one miss line was spent. */
    shipTrack = null;
    /* CAN THIS ORBIT EVER REACH IT? The world turns under her, so any
     * longitude comes round; latitude does not. Her track runs between
     * plus and minus her inclination to the world's equator, and a pip
     * more than PIP_CROSS beyond that band is never within a pod's reach. */
    var warn = null;
    if (Sim && V && Sim.spinPole && G.ship && !G.ship.landed) {
      var hs = Sim.bodyState(world, sys, t), rel = V.sub(G.ship.pos, hs.pos), vr = V.sub(G.ship.vel, hs.vel);
      var nrm = V.cross(rel, vr);
      if (V.len(rel) < world.radius * S.RANGE_R && V.len(nrm) > 1e-9) {
        var inc = Math.acos(Math.max(-1, Math.min(1, Math.abs(V.dot(V.norm(nrm), Sim.spinPole(world)))))) * DEG;
        var short = Math.abs(c.lat * DEG) - inc;
        if (short > PIP_CROSS) warn = 'your orbit passes ' + Math.round(short) + ' degrees ' + (c.lat > 0 ? 'south' : 'north') +
                                      ' of the pip - it needs a steeper orbit to be reached';
      }
    }
    return { ok: true, pip: pip, warn: warn,
             text: 'Pip set on ' + world.name + '  \u2014  the ' + (crewed ? 'crewed ' : '') + 'pod goes on the pass that carries you over it' };
  }
  /* One judged step of one pip's pass. `sub` is the point under the ship. */
  function judgePip(G, sys, t, world, pip, sub, out) {
    var tr = pipTrack[pip.id] || (pipTrack[pip.id] = { prev: null, min: Infinity, done: false, closing: false });
    var a = arcDeg(sub.lat, sub.lon, pip.lat, pip.lon);
    if (tr.prev === null) { tr.prev = a; tr.min = a; tr.minLat = sub.lat; tr.minLon = sub.lon; return false; }
    if (a < tr.min) { tr.min = a; tr.minLat = sub.lat; tr.minLon = sub.lon; }
    /* Only a pass she was seen CLOSING on has a closest approach. A pip set
     * while she is already flying away from it, or the far side of the world
     * where the arc turns round at a hundred degrees, is not one. */
    if (a < tr.prev - 1e-9) tr.closing = true;
    var gone = false;
    /* She was closing and is not any more: that was closest approach. */
    if (!tr.done && tr.closing && tr.min < 90 && a > tr.prev && tr.min >= tr.prev - 1e-9) {
      tr.done = true;
      if (tr.min <= PIP_CROSS) {
        var r = pip.crewed ? (global.Outposts && global.Outposts.found ? global.Outposts.found(G, sys, t, world, pip.cell)
                                                                      : { ok: false, why: 'no Guild here' })
                           : deployAt(G, sys, t, world, pip.cell);
        if (r.ok) { out.push('Pip reached - ' + r.text); gone = true; }
        else out.push('Pip not dropped: ' + (r.why || 'refused'));
      } else if (!pip.missSaid) {
        pip.missSaid = true;
        var dLat = (tr.minLat - pip.lat) * DEG, dLon = (tr.minLon - pip.lon) * DEG;
        dLon = ((dLon + 540) % 360) - 180; dLon *= Math.cos(pip.lat);
        var way = Math.abs(dLat) >= Math.abs(dLon) ? (dLat > 0 ? 'north' : 'south') : (dLon > 0 ? 'east' : 'west');
        out.push('Pip missed: your orbit passed ' + Math.round(tr.min) + ' degrees ' + way + ' of it  \u2014  it waits for a pass inside ' + PIP_CROSS);
      }
    }
    /* Half a world away, the pass is over and the next one starts clean. */
    if (a > 90) { tr.done = false; tr.closing = false; tr.min = a; }
    tr.prev = a;
    return gone;
  }
  /* The pass in hand belongs to one sitting of one career. A save loaded
   * in the same page keeps its pips' ids, and the old pass with them: six
   * degrees short of a pip, load an earlier save, and the first frame took
   * the jump for closest approach and dropped the pod ninety degrees out.
   * save.js calls this on every load and every new career. */
  function resetPips() { pipTrack = {}; shipTrack = null; }
  /* WHAT THE DESK OFFERS FOR BELTS (the branch review). A belt cannot be
   * nav-locked, and the desk's one row renews only a locked body and gave
   * a tie in coverage to the world - so a belt claim could never be
   * renewed, only left to lapse and refiled, and a fully swept belt was
   * not on offer beside a fully mapped world, with no word why. Belts get
   * their own two rows: to file, the best-mapped one she does not hold;
   * to renew, the held one that lapses soonest. Pure, so it can be tested
   * without the desk. */
  function beltOffers(G, sys, t) {
    var file = null, fileCov = -1, renew = null, renewUntil = Infinity;
    (sys.belts || []).forEach(function (bl) {
      var ck = claimable(G, sys, bl, t);
      if (!ck.ok) return;
      if (ck.renew) {
        var live = claimFor(G, ck.key, t);
        if (live.until < renewUntil) { renewUntil = live.until; renew = bl; }
      } else if (G.surveys[ck.key].cov > fileCov) { fileCov = G.surveys[ck.key].cov; file = bl; }
    });
    return { file: file, renew: renew };
  }
  function stepPips(G, sys, t) {
    var out = [], Sim = global.Sim, V = global.V, S = Sv();
    if (!G || !G.pips || !G.pips.length || !Sim || !S || !G.ship) { shipTrack = null; return out; }
    var star = (G.here && G.here.id) || 'sys', s = G.ship;
    var mine = G.pips.filter(function (p) { return p.star === star && sys.byId[p.body]; });
    if (!mine.length || s.landed || s.docked) { shipTrack = null; return out; }
    /* One world at a time: the one she is inside the scanner's range of. */
    var world = null, rel = null;
    for (var i = 0; i < mine.length && !world; i++) {
      var b = sys.byId[mine[i].body], r0 = V.sub(s.pos, Sim.bodyState(b, sys, t).pos);
      if (V.len(r0) < b.radius * S.RANGE_R) { world = b; rel = r0; }
    }
    if (!world) {
      mine.forEach(function (p) { delete pipTrack[p.id]; });
      shipTrack = null;
      return out;
    }
    /* The steps between last frame and this one. */
    var steps = [{ rel: rel, t: t }];
    if (shipTrack && shipTrack.body === world.id && shipTrack.star === star && t > shipTrack.t) {
      var a0 = V.norm(shipTrack.rel), a1 = V.norm(rel);
      var ang = Math.acos(Math.max(-1, Math.min(1, V.dot(a0, a1)))) * DEG;
      var n = Math.min(180, Math.ceil(ang / PIP_STEP));
      if (n > 1) {
        steps = [];
        var th = ang / DEG, sn = Math.sin(th);
        for (var k = 1; k <= n; k++) {
          var u = k / n, w0 = Math.sin((1 - u) * th) / sn, w1 = Math.sin(u * th) / sn;
          steps.push({ rel: V.add(V.scale(a0, w0), V.scale(a1, w1)), t: shipTrack.t + (t - shipTrack.t) * u });
        }
      }
    }
    shipTrack = { body: world.id, star: star, rel: rel, t: t };
    steps.forEach(function (st) {
      var hs = Sim.bodyState(world, sys, st.t);
      var sub = Sim.landSpot(world, sys, st.t, V.add(hs.pos, st.rel));
      G.pips = G.pips.filter(function (p) {
        if (p.star !== star || p.body !== world.id) return true;
        var gone = judgePip(G, sys, t, world, p, sub, out);
        if (gone) delete pipTrack[p.id];
        return !gone;
      });
    });
    return out;
  }

  function collect(G, sys, t, d) {
    var h = hopper(G, d, t);
    var Sim = global.Sim;
    var room = G.ship.cargoCap - (Sim ? Sim.cargoMass(G.ship) : 0);
    var take = Math.max(0, Math.min(Math.floor(h.tonnes), Math.floor(room)));
    var note = h.stripped ? 'someone emptied it on ' + (d.name) + ' while you were away; ' : '';
    if (take > 0) {
      G.ship.cargo[d.cid] = (G.ship.cargo[d.cid] || 0) + take;
      if (Sim) Sim.refreshShip(G.ship);
      G.extracted = G.extracted || {};
      var ex = G.extracted[d.key] = G.extracted[d.key] || {};
      ex[d.cid] = (ex[d.cid] || 0) + take;
    }
    d.base = Math.max(0, h.tonnes - take);
    d.baseT = resumeFor(G, d, Math.min(t, (G.claims && G.claims[d.key]) ? G.claims[d.key].until : t));
    var name = Sv() ? Sv().NAMES[d.cid] : d.cid;
    return { ok: take > 0, taken: take, left: d.base,
             text: take > 0 ? note + take + ' t of ' + name.toLowerCase() + ' aboard' +
                              (d.base >= 1 ? ' - ' + Math.floor(d.base) + ' t left, no room' : '')
                            : note + (room < 1 ? 'no room in the hold' : 'hopper empty') };
  }

  /* Pick a drone back up (shift+N beside it): it comes back aboard, its
   * hopper with it if there is room. */
  function recover(G, sys, t, at) {
    var world = at ? landedWorld(G, sys) : null;
    /* On foot on a rock, the one at your feet (act, above). */
    var mine = world && world.rockRef ? atFeet(G, sys, t, world, at) : null;
    var near = world && world.rockRef ? (mine ? [mine] : []) : dronesNear(G, sys, t);
    if (!near.length) {
      var theirs = npcNear(G, sys, t);
      if (theirs.length) return pry(G, sys, t, theirs[0]);
      return { ok: false, why: 'no drone here' };
    }
    var d = near[0];
    var got = collect(G, sys, t, d);
    if (d.base >= 1) return { ok: false, why: 'empty the hopper first - ' + Math.floor(d.base) + ' t still in it' };
    G.drones = G.drones.filter(function (x) { return x !== d; });
    G.ship.drones = (G.ship.drones || 0) + 1;
    return { ok: true, text: (got.taken ? got.text + '; ' : '') + 'drone back aboard' };
  }

  /* THE CREWED POD (2026-12-12, Astra: "a deluxe drone pod which can take
   * a crew of 2 with to establish a station if the vein is good enough").
   * Sold here beside the drones; what it does is outposts.js found. The
   * price is Claude's number, set against what it replaces: two drones
   * (19,000) and the Guild's frame (15,000) are 34,000 and forty drone-days,
   * and this is one pod that stands in days - dearer, for the time. */
  var CREW_POD_PRICE = 42000, CREW_POD_MAX = 1;
  function buyCrewPod(G) {
    if (!G.ship) return { ok: false };
    if ((G.ship.crewPods || 0) >= CREW_POD_MAX) return { ok: false, why: 'one crewed pod is all the racks take' };
    if (G.ship.credits < CREW_POD_PRICE) return { ok: false, why: CREW_POD_PRICE.toLocaleString('en-US') + ' cr' };
    G.ship.credits -= CREW_POD_PRICE;
    G.ship.crewPods = (G.ship.crewPods || 0) + 1;
    return { ok: true };
  }
  function buyDrone(G) {
    if (!G.ship) return { ok: false };
    if ((G.ship.drones || 0) >= DRONE_MAX) return { ok: false, why: 'racks full - ' + DRONE_MAX + ' aboard' };
    if (G.ship.credits < DRONE_PRICE) return { ok: false, why: DRONE_PRICE + ' cr' };
    G.ship.credits -= DRONE_PRICE;
    G.ship.drones = (G.ship.drones || 0) + 1;
    return { ok: true };
  }


  /* ==== OTHER PROSPECTORS (2026-10-18) ===================================
   * Astra: "we should be able to steal from other pilots' mining drones."
   * Answers: take the HOPPER or the DRONE ITSELF; stolen ore is HOT - a
   * scan finds it, Guild halls refuse it, a fence buys it - and the owner
   * reports the theft when they next come round to empty the drone.
   *
   * Their drones are the player's drones with someone else's name on them:
   * timetable records, nothing ticks. They are DERIVED, not generated:
   * hashed off the star's id and each world's id, read lazily and cached
   * per star, so nothing in generate.js changes and no seed fingerprint
   * moves. An owner empties each drone every PERIOD days at a hashed phase;
   * what is in the hopper is the dig since the later of that service and
   * the last time YOU emptied it (G.npcDrones[id] = { baseT, base, gone }).
   */
  var NPC_OWNERS_A = ['Ibarra', 'Halloran', 'Okonkwo', 'Lindqvist', 'Castellan', 'Sato', 'Petrov',
                      'Vashti', 'Brandt', 'Mbeki', 'Quist', 'Delacroix', 'Ferro', 'Amundsen'];
  var NPC_OWNERS_B = ['Ore Co.', 'Prospecting', '& Daughters', 'Mineral Rights', 'Diggings',
                      'Claim & Survey', 'Extraction', 'Brothers'];
  var NPC_PERIOD_MIN = 18, NPC_PERIOD_SPAN = 34;   // days between an owner's visits
  var THEFT_BOUNTY = 900;                          // cr, plus a share of what was taken
  var THEFT_VALUE_SHARE = 0.5;
  var FENCE_ORE = 0.6, FENCE_ORE_SYND = 0.85;      // of the market's sell price
  var FENCE_DRONE = 0.4, FENCE_DRONE_SYND = 0.55;  // of DRONE_PRICE

  var npcCache = {};
  function poss(name) { return /s$/.test(name) ? name + "'" : name + "'s"; }
  function starOf(G) { return (G.here && G.here.id) || 'sys'; }

  function npcDrones(G, sys) {
    var star = starOf(G);
    if (npcCache[star] && npcCache[star].sys === sys) return npcCache[star].list;
    var list = [], S = Sv();
    var ports = (sys && sys.ports) || [];
    if (S && S.deposits && ports.length) {
      (sys.bodies || []).forEach(function (b) {
        if (b.kind !== 'planet' && b.kind !== 'moon') return;
        var rows;
        try { rows = S.deposits(b, sys) || []; } catch (e) { rows = []; }
        rows = rows.filter(function (r) { return r.cid !== 'hydrogen' && r.grade > 0; });
        if (!rows.length) return;
        rows.sort(function (a, c) { return c.grade - a.grade; });
        var h = function (s) { return S.hash01(star + ':pros:' + b.id + ':' + s); };
        var chance = (0.04 + 0.18 * Math.min(1, rows[0].grade)) * (b.habitable ? 0.5 : 1);
        if (h('claim') >= chance) return;
        var owner = NPC_OWNERS_A[Math.floor(h('a') * NPC_OWNERS_A.length)] + ' ' +
                    NPC_OWNERS_B[Math.floor(h('b') * NPC_OWNERS_B.length)];
        var home = ports[Math.floor(h('port') * ports.length)];
        var fac = (home && home.faction) || 'civil';
        var n = 1 + Math.floor(h('n') * 3);
        for (var k = 0; k < n; k++) {
          var pick = rows[(rows.length > 1 && h('pick' + k) < 0.35) ? 1 : 0];
          list.push({
            id: 'npc-' + star + '-' + b.id + '-' + k, npc: true, owner: owner, fac: fac,
            home: home ? home.name : null,
            key: star + ':' + b.id, star: star, body: b.id, name: b.name,
            /* Radians, like every ground point (Sim.surfaceOffset): within 60 deg of the equator. */
            at: { lat: (h('lat' + k) - 0.5) * 2.0944, lon: (h('lon' + k) - 0.5) * 2 * Math.PI, elevation: 0 },
            cid: pick.cid, grade: pick.grade,
            period: (NPC_PERIOD_MIN + h('per' + k) * NPC_PERIOD_SPAN) * DAY,
            phase: h('ph' + k)
          });
        }
      });
    }
    npcCache[star] = { sys: sys, list: list };
    return list;
  }
  function npcState(G, d) { return (G.npcDrones && G.npcDrones[d.id]) || null; }
  function npcLive(G, d, t) { var s = npcState(G, d); return !(s && s.gone !== undefined && s.gone <= t); }
  /* The owner's last visit at or before t. */
  function npcLastService(d, t) {
    var off = d.phase * d.period;
    return Math.floor((t - off) / d.period) * d.period + off;
  }
  function npcNextService(d, t) { return npcLastService(d, t) + d.period; }
  function npcHopper(G, d, t) {
    var rate = DRONE_RATE * d.grade / DAY;
    var svc = npcLastService(d, t), st = npcState(G, d), level;
    if (st && st.baseT > svc) level = (st.base || 0) + rate * (t - st.baseT);
    else level = rate * (t - svc);
    return { tonnes: Math.max(0, Math.min(HOPPER, level)), cid: d.cid, full: level >= HOPPER };
  }
  function npcOn(G, sys, key, t) {
    return npcDrones(G, sys).filter(function (d) { return d.key === key && npcLive(G, d, t); });
  }
  /* The ground point, riding the world's spin like a pad. */
  function groundPos(sys, d, t) {
    var b = bodyOf(sys, d), Sim = global.Sim, V = global.V;
    if (!b || !Sim) return null;
    return V.add(Sim.bodyState(b, sys, t).pos, Sim.surfaceOffset(b, d.at, t).pos);
  }
  function npcNear(G, sys, t) {
    var s = G.ship, V = global.V, out = [];
    npcDrones(G, sys).forEach(function (d) {
      if (!npcLive(G, d, t)) return;
      var p = groundPos(sys, d, t);
      if (p && V.dist(p, s.pos) <= NEAR_KM) out.push(d);
    });
    return out;
  }

  /* ---- hot goods --------------------------------------------------------- */
  function hotOf(G, cid) {
    var s = G.ship, h = s && s.hot;
    if (!h || !(h[cid] > 0)) return 0;
    var held = (s.cargo && s.cargo[cid]) || 0;
    if (h[cid] > held) { h[cid] = held; if (!(held > 0)) delete h[cid]; }
    return h[cid] || 0;
  }
  function addHot(G, cid, t) {
    G.ship.hot = G.ship.hot || {};
    G.ship.hot[cid] = (G.ship.hot[cid] || 0) + t;
  }
  /* Selling: take the hot tonnes off the tag as they go. */
  function spendHot(G, cid, t) {
    var h = hotOf(G, cid);
    if (h > 0) { G.ship.hot[cid] = Math.max(0, h - t); if (!G.ship.hot[cid]) delete G.ship.hot[cid]; }
  }
  /* Who will take it: a back room that is not a Guild hall. */
  function isFence(port) {
    var m = port && port.market;
    return !!(m && m.blackMarket && (m.role || m.roleId) !== 'mining');
  }
  /* Where it goes: every system has one (generate.js, a fence in every
   * system). Named, because a back room is not on any board. */
  function fenceIn(sys) {
    var ps = (sys && sys.ports) || [];
    for (var i = 0; i < ps.length; i++) if (isFence(ps[i])) return ps[i];
    return null;
  }
  function fenceOreMult(sys) { return sys && sys.pirateHeld ? FENCE_ORE_SYND : FENCE_ORE; }
  function fenceDronePrice(sys) {
    return Math.round(DRONE_PRICE * (sys && sys.pirateHeld ? FENCE_DRONE_SYND : FENCE_DRONE));
  }

  function logTheft(G, sys, d, t, what, value) {
    G.thefts = G.thefts || [];
    var S = Sv();
    var lag = (0.3 + (S ? S.hash01(d.id + ':rep:' + Math.round(t)) : 0.5) * 1.7) * DAY;
    G.thefts.push({ id: d.id, owner: d.owner, fac: d.fac, star: d.star, world: d.name, what: what,
                    anon: !!(G.ship && G.ship.silent),
                    t: t, value: Math.round(value), reportAt: npcNextService(d, t) + lag, reported: false });
  }
  /* The owner comes round, finds it, and calls it in. Lazy, like the rest. */
  function tickThefts(G, t, hooks) {
    var list = G.thefts;
    if (!list || !list.length) return 0;
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (f.reported || t < f.reportAt) continue;
      f.reported = true; n++;
      /* Taken while running silent: nobody knows whose ship it was. */
      if (f.anon) {
        if (hooks && hooks.say) hooks.say(f.owner + ' found their ' + (f.what === 'drone' ? 'drone gone' : 'hopper empty') +
                                          ' on ' + f.world + ' - reported, but nobody logged the ship', 6);
        continue;
      }
      var b = THEFT_BOUNTY + Math.round(f.value * THEFT_VALUE_SHARE);
      G.wanted = G.wanted || {};
      G.wanted[f.fac] = (G.wanted[f.fac] || 0) + b;
      if (hooks && hooks.say) {
        hooks.say(f.owner + ' found their ' + (f.what === 'drone' ? 'drone gone' : 'hopper empty') +
                  ' on ' + f.world + ' - THEFT REPORTED, bounty now ' + Math.round(G.wanted[f.fac]) + ' cr', 7);
      }
      if (hooks && hooks.sound) hooks.sound('warn');
    }
    /* Keep the last few reported ones for the record; drop the rest. */
    if (list.length > 40) G.thefts = list.filter(function (f) { return !f.reported; }).concat(
      list.filter(function (f) { return f.reported; }).slice(-20));
    return n;
  }

  /* N beside someone else's drone: empty its hopper into your hold. */
  function steal(G, sys, t, d) {
    var h = npcHopper(G, d, t);
    var Sim = global.Sim;
    var room = G.ship.cargoCap - (Sim ? Sim.cargoMass(G.ship) : 0);
    var take = Math.max(0, Math.min(Math.floor(h.tonnes), Math.floor(room)));
    var name = (Sv() && Sv().NAMES[d.cid]) || d.cid;
    if (take <= 0) {
      return { ok: false, why: room < 1 ? 'no room in the hold' : poss(d.owner) + ' hopper is empty' };
    }
    G.ship.cargo[d.cid] = (G.ship.cargo[d.cid] || 0) + take;
    addHot(G, d.cid, take);
    if (Sim) Sim.refreshShip(G.ship);
    G.npcDrones = G.npcDrones || {};
    var st = G.npcDrones[d.id] = G.npcDrones[d.id] || {};
    st.base = Math.max(0, h.tonnes - take); st.baseT = t;
    var Eco = global.Economy, base = (Eco && Eco.BY_ID[d.cid]) ? Eco.BY_ID[d.cid].base : 50;
    logTheft(G, sys, d, t, 'hopper', take * base);
    var fz = fenceIn(sys);
    return { ok: true, taken: take, text: take + ' t of ' + name.toLowerCase() + ' out of ' + poss(d.owner) +
             ' drone - HOT: ' + (fz ? 'the back room at ' + fz.name + ' will take it' : 'a fence will take it') +
             ', the Guild will not' };
  }
  /* SHIFT+N beside it: pry the drone loose. Hopper first, same as yours. */
  function pry(G, sys, t, d) {
    var h = npcHopper(G, d, t);
    if (h.tonnes >= 1) return { ok: false, why: 'empty its hopper first (N) - ' + Math.floor(h.tonnes) + ' t in it' };
    if ((G.ship.drones || 0) >= DRONE_MAX) return { ok: false, why: 'racks full - ' + DRONE_MAX + ' aboard' };
    G.npcDrones = G.npcDrones || {};
    var st = G.npcDrones[d.id] = G.npcDrones[d.id] || {};
    st.gone = t;
    G.ship.drones = (G.ship.drones || 0) + 1;
    /* SIGNED PAPER MAKES IT A RECOVERY, not a theft (fieldwork.js). Same
     * hands, same rock, same pod - the difference is whether the owner
     * asked, and the owner asking is a contract on your books. */
    var FW = global.Fieldwork;
    var lawful = FW && FW.lawfulPry ? FW.lawfulPry(G, d.id) : null;
    if (lawful) {
      return { ok: true, lawful: true,
               text: poss(d.owner) + ' pod recovered and racked - take it to ' + lawful.toName };
    }
    G.ship.hotDrones = (G.ship.hotDrones || 0) + 1;
    logTheft(G, sys, d, t, 'drone', DRONE_PRICE);
    return { ok: true, text: poss(d.owner) + " drone pried loose and racked - HOT until it is set down or fenced" };
  }
  /* A fence buys a stolen drone. */
  function fenceDrone(G, sys, port) {
    if (!isFence(port)) return { ok: false, why: 'no fence here' };
    if (!(G.ship.hotDrones > 0)) return { ok: false, why: 'no stolen drone aboard' };
    var p = fenceDronePrice(sys);
    G.ship.hotDrones -= 1; G.ship.drones = Math.max(0, (G.ship.drones || 0) - 1);
    G.ship.credits += p;
    return { ok: true, paid: p };
  }

  var Claims = {
    CLAIM_FEE: CLAIM_FEE, CLAIM_DAYS: CLAIM_DAYS, CLAIM_MIN_COV: CLAIM_MIN_COV,
    beltOf: beltOf, bodyOf: bodyOf, sweepRocks: sweepRocks,
    buyCrewPod: buyCrewPod, CREW_POD_PRICE: CREW_POD_PRICE, CREW_POD_MAX: CREW_POD_MAX, landedWorld: landedWorld,
    placePip: placePip, stepPips: stepPips, resetPips: resetPips, beltOffers: beltOffers, pipLabel: pipLabel, PIP_CROSS: PIP_CROSS, POD_FUEL: POD_FUEL,
    DRONE_PRICE: DRONE_PRICE, DRONE_MAX: DRONE_MAX, DRONE_RATE: DRONE_RATE, HOPPER: HOPPER, NEAR_KM: NEAR_KM,
    claimFor: claimFor, claimable: claimable, fileClaim: fileClaim, resumeAt: resumeAt,
    stripRate: stripRate, lastStripBefore: lastStripBefore, hopper: hopper,
    dronesNear: dronesNear, landedWorld: landedWorld,
    act: act, deploy: deploy, deployAt: deployAt, orbitDrop: orbitDrop, bestCell: bestCell, podWorld: podWorld, POD_FUEL: POD_FUEL, collect: collect, recover: recover, buyDrone: buyDrone, keyOf: keyOf,
    npcDrones: npcDrones, npcOn: npcOn, npcNear: npcNear, npcHopper: npcHopper, npcLive: npcLive,
    npcLastService: npcLastService, npcNextService: npcNextService, groundPos: groundPos,
    steal: steal, pry: pry, fenceDrone: fenceDrone, tickThefts: tickThefts,
    hotOf: hotOf, addHot: addHot, spendHot: spendHot, isFence: isFence,
    fenceOreMult: fenceOreMult, fenceIn: fenceIn, fenceDronePrice: fenceDronePrice,
    THEFT_BOUNTY: THEFT_BOUNTY, FENCE_ORE: FENCE_ORE, FENCE_ORE_SYND: FENCE_ORE_SYND
  };
  global.Claims = Claims;
  if (typeof module !== 'undefined' && module.exports) module.exports = Claims;
})(typeof window !== 'undefined' ? window : globalThis);
