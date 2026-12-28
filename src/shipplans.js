/* shipplans.js - the game's own ships, as plans to work from (2026-12-28).
 *
 * The decks the game builds (shipdeck.js, navaldeck.js) are already rooms
 * with straight walls and doors that name the rooms they join, so a ship
 * opens in the designer as she is: every room, every door, every deck, to
 * the centimetre. It is a COPY. The hull's layout is read and never
 * written, and nothing in the game is built from the plan.
 *
 * WALLS. The game's rooms are their insides, 0.16 m of bulkhead between
 * them (WALL_T); a plan's rooms are drawn to the middle of the wall, so
 * each grows by half of it and neighbours touch. A dozen places in 23 hulls
 * do not come out even (a crawlway's bend laid over itself, a double
 * bulkhead); those are pulled to their door, or trimmed clear.
 */
(function (global) {
  'use strict';
  var HALF = 0.08;
  /* The game's kind of room -> the designer's piece. The naval decks say
   * what a room is in `sub`. */
  var PIECE = {
    cockpit: 'cockpit', bridgedeck: 'bridge', cic: 'bridge', dccentral: 'bridge', plot: 'bridge', flagplot: 'bridge',
    passage: 'spine', cross: 'spine', lobby: 'junction', landing: 'junction', tunnel: 'service', platform: 'tram',
    airlock: 'airlock', quarters: 'quarters', berthing: 'quarters', cabin: 'quarters',
    cargo: 'cargo', stowage: 'cargo', lifesupport: 'lifesupport', engine: 'engine', reactor: 'reactor', reactorctl: 'reactorctl',
    hangar: 'hangar', lift: 'lift', medbay: 'ship:medbay', sickbay: 'ship:medbay', radio: 'ship:radio', signals: 'ship:radio',
    fleet: 'ship:fleet', mess: 'ship:mess', galley: 'ship:mess', dining: 'ship:mess', wardroom: 'ship:mess',
    lounge: 'ship:lounge', office: 'ship:office', briefing: 'ship:office', ready: 'ship:office', stores: 'ship:stores',
    repair: 'ship:workshop', aux: 'ship:workshop', magazine: 'ship:magazine'
  };
  function pieceFor(r) { return PIECE[r.kind === 'naval' ? r.sub : r.kind] || 'ship:compartment'; }

  /* The hulls there are, smallest first, for a list to pick from. */
  function list() {
    var H = (global.Combat && global.Combat.HULLS) || {}, order = { S: 0, M: 1, L: 2, XL: 3 };
    return Object.keys(H).map(function (id) { return { id: id, name: H[id].name || id, size: H[id].size }; })
      .sort(function (a, b) { return (order[a.size] - order[b.size]) || (a.name < b.name ? -1 : 1); });
  }

  /* A plain name for a file: letters, numbers, spaces, - and _. */
  function planName(s) { return String(s).replace(/[^a-z0-9 _-]/gi, '').trim().slice(0, 40) || 'ship'; }

  function fromHull(id) {
    var SP = global.StationPlans, PE = global.PlanEdit, H = global.Combat && global.Combat.HULLS;
    if (!H || !Object.prototype.hasOwnProperty.call(H, id)) return { ok: false, why: 'there is no ship called "' + id + '"' };
    var it = null;
    try { it = global.Render.shipInterior({ hullId: id, bornId: id + '-1', dryMass: H[id].dryMass, cargo: {}, airlock: { ramp: 0 } }); } catch (e) { it = null; }
    if (!it || !it.plan) return { ok: false, why: 'the ' + (H[id].name || id) + ' has no decks to open' };
    return fromPlan(it.plan, planName((H[id].name || id) + ' copy'));
  }

  function fromPlan(gp, name) {
    var SP = global.StationPlans, PE = global.PlanEdit, cm = SP.cm;
    var plan = SP.blank('ship', name), keys = gp.decks ? Object.keys(gp.decks) : ['main'], byId = {}, lifts = {}, deckOf = {};
    plan.decks = keys.map(function (k, i) {
      var y = gp.decks ? gp.decks[k].floorY : gp.floorY;
      deckOf[k] = 'd' + i;
      var d = { id: 'd' + i, y: cm(y) }, nm = gp.deckName && gp.deckName[k];
      if (typeof nm === 'string') nm = nm.replace(/\s+/g, ' ').slice(0, 40).trim();
      if (nm && SP.okName(nm)) d.name = nm;
      return d;
    });
    keys.forEach(function (k) {
      var dp = gp.decks ? gp.decks[k] : gp;
      dp.rooms.forEach(function (r) {
        if (![r.x0, r.x1, r.z0, r.z1].every(isFinite)) return;
        var box = { x0: cm(r.x0 - HALF), x1: cm(r.x1 + HALF), z0: cm(r.z0 - HALF), z1: cm(r.z1 + HALF) };
        /* One lift, however many decks it stops at: the game gives its car
         * a room on each. */
        var pid = pieceFor(r), key = pid === 'lift' ? [box.x0, box.x1, box.z0, box.z1].join() : null, p = key && lifts[key];
        if (p) p.decks.push(deckOf[k]);
        else {
          p = { uid: 'p' + (++plan.seq), id: pid, decks: [deckOf[k]], x0: box.x0, x1: box.x1, z0: box.z0, z1: box.z1, rot: 0 };
          if (r.label && r.label !== SP.PIECES[pid].label && SP.okName(r.label)) p.name = r.label;
          plan.pieces.push(p);
          if (key) lifts[key] = p;
        }
        byId[k + '/' + r.id] = p;
      });
    });
    /* A lift that never leaves its deck is a room she has, not a lift. */
    plan.pieces.forEach(function (p) { if (p.id === 'lift' && p.decks.length < 2) p.id = 'junction'; });
    /* A crawlspace bent round a corner is two slots half a metre wide, which
     * a yard cannot build standing up in. Where the corner is free it is one
     * room, the corner filled in. */
    keys.forEach(function (k) {
      var bent = plan.pieces.filter(function (p) { return p.id === 'lifesupport' && p.decks[0] === deckOf[k]; });
      if (bent.length !== 2 || !bent.some(function (p) { return Math.min(p.x1 - p.x0, p.z1 - p.z0) < 0.9; })) return;
      var a = bent[0], b = bent[1], u = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) };
      plan.pieces.splice(plan.pieces.indexOf(b), 1);
      if (PE.blocker(plan, u, a.decks, a.uid)) { plan.pieces.push(b); return; }
      a.x0 = u.x0; a.x1 = u.x1; a.z0 = u.z0; a.z1 = u.z1;
      Object.keys(byId).forEach(function (q) { if (byId[q] === b) byId[q] = a; });
    });

    var ways = [];
    keys.forEach(function (k) {
      (gp.decks ? gp.decks[k] : gp).doors.forEach(function (d) {
        var a = byId[k + '/' + d.a], b = byId[k + '/' + d.b];
        if (a && b && a !== b) ways.push({ a: a, b: b, d: d });
      });
    });
    /* A wider gap than a bulkhead: bring the first room up to the second. */
    function reachOver(a, b, ax) {
      var lo = ax + '0', hi = ax + '1';
      if (b[lo] - a[hi] > 1e-6) stretch(a, hi, b[lo]) || stretch(b, lo, a[hi]);
      else if (a[lo] - b[hi] > 1e-6) stretch(a, lo, b[hi]) || stretch(b, hi, a[lo]);
    }
    function stretch(p, side, to) {
      var b = PE.boxOf(p); b[side] = to;
      if (PE.blocker(plan, b, p.decks, p.uid)) return false;
      p[side] = to;
      return true;
    }
    /* Rooms laid over one another: the later gives way, by whichever side
     * costs it least and leaves its doors a wall to stand in. */
    function trim() {
      for (var i = 0; i < plan.pieces.length; i++) for (var j = 0; j < i; j++) {
        var p = plan.pieces[i], q = plan.pieces[j];
        if (!SP.sharesDeck(p, q) || !SP.overlaps(p, q)) continue;
        var cuts = [];
        [[p, q], [q, p]].forEach(function (pr) {
          var m = pr[0], o = pr[1];
          [['x0', o.x1], ['x1', o.x0], ['z0', o.z1], ['z1', o.z0]].forEach(function (c) {
            var b = PE.boxOf(m); b[c[0]] = c[1];
            if (b.x1 - b.x0 < 0.4 || b.z1 - b.z0 < 0.4) return;
            var lost = ways.filter(function (w) { return (w.a === m && !meets(b, w.b, w.d)) || (w.b === m && !meets(b, w.a, w.d)); }).length;
            cuts.push({ m: m, side: c[0], to: c[1], cost: lost * 1000 + Math.abs(m[c[0]] - c[1]) });
          });
        });
        cuts.sort(function (a, b) { return a.cost - b.cost; });
        if (cuts.length) cuts[0].m[cuts[0].side] = cuts[0].to;
      }
    }
    function need(d) { return Math.min(SP.doorNeeds(plan, 'door'), d.w || 0.9); }
    function meets(a, b, d) { return !!SP.sharedWall(a, b, need(d) - 0.011); }
    trim();
    ways.forEach(function (w) { reachOver(w.a, w.b, w.d.axis === 'x' ? 'x' : 'z'); });
    var lost = 0;
    ways.forEach(function (w) {
      if (plan.doors.some(function (e) { return (e.a === w.a.uid && e.b === w.b.uid) || (e.a === w.b.uid && e.b === w.a.uid); })) return;
      /* No door in it: the two are one space, open across. */
      var r = SP.addDoor(plan, w.a.uid, w.b.uid, 'door');
      if (!r.ok) r = SP.addDoor(plan, w.a.uid, w.b.uid, 'hatch');
      if (!r.ok) { lost++; return; }
      /* Where she has it, not in the middle of the wall. */
      var wall = SP.sharedWall(w.a, w.b, SP.doorNeeds(plan, r.door.kind)), c = w.d.axis === 'x' ? [w.d.z0, w.d.z1] : [w.d.x0, w.d.x1], mid = (c[0] + c[1]) / 2, room = (wall.len - r.door.w) / 2;
      if (isFinite(mid) && wall.axis === w.d.axis) r.door.along = cm(Math.max(wall.along - room, Math.min(wall.along + room, mid)));
    });

    /* Her ladders: the game marks each at both its ends, one after the
     * other. Port and starboard pairs between the same rooms are one way. */
    var climbs = (gp.items || []).filter(function (i) { return i.kind === 'climb' && deckOf[i.deck] && deckOf[i.to]; });
    function roomAt(dk, x, z) {
      var best = null, bd = 0.6;
      plan.pieces.forEach(function (p) {
        if (!SP.isWalk(p) || p.decks.indexOf(dk) < 0) return;
        var d = Math.max(p.x0 - x, x - p.x1, p.z0 - z, z - p.z1, 0);
        if (d < bd) { bd = d; best = p; }
      });
      return best;
    }
    for (var i = 0; i + 1 < climbs.length; i++) {
      var u = climbs[i], v = climbs[i + 1];
      if (u.to !== v.deck || v.to !== u.deck) continue;
      i++;
      var ra = roomAt(deckOf[u.deck], u.x, u.z), rb = roomAt(deckOf[v.deck], v.x, v.z);
      if (!ra || !rb || ra === rb) continue;
      var at = PE.ladderSpot(ra, rb, u.x, u.z);
      if (at) SP.addLadder(plan, ra.uid, rb.uid, at.x, at.z);
    }
    /* A room the game walks into without a door of its own (a crawlway's
     * bend): joined to what it touches, by a hatch if that is all it has
     * the wall for. The Carrier's stowage stays apart, because it is: a
     * hoist takes ships down there and nobody walks. */
    plan.pieces.forEach(function (p) {
      if (plan.doors.some(function (d) { return d.a === p.uid || d.b === p.uid; })) return;
      if (PE.connect(plan, p.uid).length) return;
      plan.pieces.some(function (q) { return q !== p && SP.sharesDeck(p, q) && SP.isWalk(q) && SP.addDoor(plan, p.uid, q.uid, 'hatch').ok; });
    });
    return { ok: true, plan: plan, lost: lost };
  }

  /* ---- what size of ship a design is ----------------------------------------
   * From what the game's hulls of each size have in common, measured
   * 2026-12-28 over all 23 (walls included, every deck counted):
   *
   *   S   56 -  68 m2 of deck, 5-6 rooms    M  105 - 132 m2, 11 rooms
   *   L  147 - 186 m2, 12 rooms             XL 309 m2 up, 18 rooms or more
   *
   * Floor is what tells them apart: no two sizes overlap. Length does not
   * (an M runs to 29.9 m, an L starts at 29.0). The lines are drawn halfway
   * across each gap. COMMON is every room that ALL hulls of a size have; a
   * design without one is still that size, and is told what is unusual.
   * test/shipplans.test.js holds both to the hulls: a new hull that breaks
   * them fails there, and these are measured again. */
  var SIZE_TOP = { S: 86, M: 140, L: 248 };
  var COMMON = {
    S: ['cockpit', 'spine', 'airlock', 'lifesupport', 'ship:radio'],
    M: ['cockpit', 'spine', 'airlock', 'bridge', 'quarters', 'ship:medbay', 'engine', 'cargo', 'lifesupport', 'ship:radio', 'ship:fleet'],
    L: ['cockpit', 'spine', 'airlock', 'bridge', 'quarters', 'cargo', 'reactorctl', 'reactor', 'ship:radio', 'ship:fleet'],
    XL: ['cockpit', 'bridge', 'junction', 'lift', 'ship:workshop', 'reactorctl', 'reactor', 'quarters', 'ship:medbay', 'engine', 'spine', 'lifesupport', 'ship:radio', 'airlock', 'cargo']
  };
  function floorArea(plan) {
    var SP = global.StationPlans;
    return plan.pieces.reduce(function (a, p) { return SP.isWalk(p) ? a + (p.x1 - p.x0) * (p.z1 - p.z0) * p.decks.length : a; }, 0);
  }
  function sizeClass(plan) {
    var a = floorArea(plan), size = a <= SIZE_TOP.S ? 'S' : a <= SIZE_TOP.M ? 'M' : a <= SIZE_TOP.L ? 'L' : 'XL', have = {};
    plan.pieces.forEach(function (p) { have[p.id] = 1; });
    return { size: size, area: a, next: SIZE_TOP[size] || null, lacks: COMMON[size].filter(function (id) { return !have[id]; }) };
  }

  var ShipPlans = { sizeClass: sizeClass, floorArea: floorArea, COMMON: COMMON, SIZE_TOP: SIZE_TOP,  list: list, fromHull: fromHull, fromPlan: fromPlan, pieceFor: pieceFor, PIECE: PIECE };
  global.ShipPlans = ShipPlans;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipPlans;
})(typeof window !== 'undefined' ? window : this);
