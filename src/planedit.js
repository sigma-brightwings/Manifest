/* planedit.js - editing a station or ship plan (2026-12-28).
 *
 * stationplans.js says what a plan is and whether it passes. This is what
 * a person does to one: snap a room to its neighbour, move it, stretch it,
 * run a hallway from here to there, take a lift down another deck. No
 * screen in it (designerui.js) and no state of its own, so it is tested
 * without either.
 *
 * EVERY REFUSAL LEAVES THE PLAN AS IT WAS, and says why in words.
 *
 * DOORS FOLLOW ROOMS. In the first designer (2026-12-19) every door was
 * made by hand, and only between walls that touched to the millimetre: a
 * room put down 1 m short looked right, was accepted, and could never have
 * a door. So a room snaps to the wall it is near (snap), and gets its doors
 * when it lands (connect).
 */
(function (global) {
  'use strict';
  var SP = function () { return global.StationPlans; };
  var EPS = 1e-6;

  /* The grid: a port is laid out in metres; a ship's passages are 1.3 m
   * wide, so a ship is laid out in tenths. */
  function step(plan) { return plan.kind === 'ship' ? 0.1 : 1; }
  function toGrid(plan, v) { var s = step(plan); return SP().cm(Math.round(v / s) * s); }
  function boxOf(p) { return { x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 }; }
  function onDecks(p, decks) { return p.decks.some(function (k) { return decks.indexOf(k) >= 0; }); }
  function others(plan, decks, ignore) {
    return plan.pieces.filter(function (p) { return p.uid !== ignore && onDecks(p, decks); });
  }
  function deckLabel(plan, id) {
    for (var i = 0; i < plan.decks.length; i++) if (plan.decks[i].id === id) return plan.decks[i].name || 'deck ' + (sorted(plan).indexOf(id) + 1);
    return id;
  }
  /* Deck ids, top first. */
  function sorted(plan) {
    return plan.decks.slice().sort(function (a, b) { return b.y - a.y; }).map(function (d) { return d.id; });
  }

  /* The furthest a room may reach: past it, a file is refused (stationplans
   * MAX_EXTENT), so nothing here may put one there. */
  function tooFar(b) { return [b.x0, b.x1, b.z0, b.z1].some(function (v) { return !isFinite(v) || Math.abs(v) > 2000; }); }

  /* What is in the way of this box on these decks, or null. */
  function blocker(plan, box, decks, ignore) {
    var o = others(plan, decks, ignore);
    for (var i = 0; i < o.length; i++) if (SP().overlaps(o[i], box)) return o[i];
    return null;
  }
  function wouldHit(plan, what, hit, decks) {
    var on = hit.decks.filter(function (k) { return decks.indexOf(k) >= 0; })[0];
    return what + ' would overlap the ' + SP().label(hit) + (plan.decks.length > 1 ? ' on ' + deckLabel(plan, on) : '');
  }

  /* ---- snapping ----------------------------------------------------------
   * Where a box near other rooms should go: out of any room it is over,
   * then wall to wall with the nearest one within `tol` metres, then slid
   * along that wall far enough for a door, then lined up with an edge if
   * one is close. With nothing near, the grid. Returns the box and the
   * rooms it would connect to. */
  function snap(plan, box, decks, ignore, tol) {
    var S = SP(), w = box.x1 - box.x0, d = box.z1 - box.z0, near = others(plan, decks, ignore);
    var need = S.doorNeeds(plan, 'door'), x = box.x0, z = box.z0;
    function at(nx, nz) { return { x0: S.cm(nx), x1: S.cm(nx + w), z0: S.cm(nz), z1: S.cm(nz + d) }; }
    /* Every wall-to-wall place beside every room near enough; the least
     * move that is free wins. */
    var best = null;
    near.forEach(function (o) {
      if (!S.isWalk(o) && !S.isFlight(o)) return;
      [['x', o.x1], ['x', o.x0 - w], ['z', o.z1], ['z', o.z0 - d]].forEach(function (c) {
        var ax = c[0] === 'x', nx = ax ? c[1] : x, nz = ax ? z : c[1];
        /* Slide along the wall until a door's width is shared. */
        var lo = ax ? o.z0 : o.x0, hi = ax ? o.z1 : o.x1, len = ax ? d : w, v = ax ? nz : nx;
        var share = Math.min(need, hi - lo, len);
        v = toGrid(plan, v);
        if (v + len < lo + share) v = lo + share - len;
        if (v > hi - share) v = hi - share;
        /* Line up an edge, or the middles, when it is a small nudge. */
        var line = [lo, hi - len, (lo + hi - len) / 2].map(function (t) { return [Math.abs(t - v), t]; }).sort(function (a, b) { return a[0] - b[0]; })[0];
        if (line[0] <= Math.min(tol / 2, len / 3)) v = line[1];
        if (ax) nz = v; else nx = v;
        var move = Math.max(Math.abs(nx - x), Math.abs(nz - z));
        /* Over a room, it is pushed out however far that is. */
        if (move > tol && !S.overlaps(o, box)) return;
        var b = at(nx, nz);
        if (blocker(plan, b, decks, ignore)) return;
        if (!best || move < best.move - EPS) best = { move: move, box: b };
      });
    });
    var out = best ? best.box : at(toGrid(plan, x), toGrid(plan, z));
    return { box: out, hit: blocker(plan, out, decks, ignore), touches: touching(plan, out, decks, ignore) };
  }
  /* The rooms this box shares enough wall with for a door. */
  function touching(plan, box, decks, ignore) {
    var S = SP(), need = S.doorNeeds(plan, 'door');
    return others(plan, decks, ignore).filter(function (o) { return S.isWalk(o) && S.sharedWall(box, o, need); });
  }

  /* ---- doors ---------------------------------------------------------------
   * A way people move through: a hallway, a lift, a stair, a catwalk. */
  function isWay(p) {
    var g = SP().PIECES[p.id].group;
    return g === 'interstitial' || g === 'elevators' || g === 'crewways';
  }
  function joined(plan, a, b) {
    return plan.doors.some(function (d) { return (d.a === a && d.b === b) || (d.a === b && d.b === a); });
  }
  /* Give a room its doors: one to each hallway, lift or stair it touches;
   * if it touches none, one to the neighbour it shares the most wall with.
   * A hallway gets one to every room it touches that has no door yet, so
   * that running a hallway past rooms joins them up. Not a bay to a bay:
   * those are ships' doors, and stay a person's choice. */
  function connect(plan, uid) {
    var S = SP(), p = S.byUid(plan, uid), made = [];
    if (!p || !S.isWalk(p)) return made;
    var t = touching(plan, p, p.decks, uid).filter(function (o) { return !joined(plan, uid, o.uid); });
    var ways = t.filter(isWay), pick;
    if (isWay(p)) pick = t.filter(function (o) { return isWay(o) || !plan.doors.some(function (d) { return d.a === o.uid || d.b === o.uid; }); });
    else if (ways.length) pick = ways;
    /* It has a way in already: moving it is not asking for another. */
    else if (plan.doors.some(function (d) { return d.a === uid || d.b === uid; })) pick = [];
    else {
      var need = S.doorNeeds(plan, 'door');
      pick = t.sort(function (a, b) { return S.sharedWall(p, b, need).len - S.sharedWall(p, a, need).len; }).slice(0, 1);
    }
    pick.forEach(function (o) {
      if (S.isFlight(p) && S.isFlight(o)) return;
      var r = S.addDoor(plan, uid, o.uid, 'door');
      if (r.ok) made.push(r.door);
    });
    return made;
  }
  /* A changed room's doors: each stays where it was in the wall if it
   * still can, slides along if it must, and goes if the rooms have parted. */
  function refit(plan, uid) {
    var S = SP(), gone = 0;
    plan.doors = plan.doors.filter(function (d) {
      if (d.a !== uid && d.b !== uid) return true;
      var a = S.byUid(plan, d.a), b = S.byUid(plan, d.b);
      if (!a || !b) { gone++; return false; }
      if (d.axis === 'y') {
        var ok = !S.sharesDeck(a, b) && ladderSpot(a, b, d.at, d.along);
        if (!ok) { gone++; return false; }
        d.at = ok.x; d.along = ok.z;
        return true;
      }
      var w = S.sharesDeck(a, b) ? S.sharedWall(a, b, S.doorNeeds(plan, d.kind)) : null;
      if (!w) { gone++; return false; }
      d.w = d.kind === 'blast' ? w.len : Math.min(S.doorWidth(plan, d.kind), w.len);
      var room = (w.len - d.w) / 2;
      if (d.axis !== w.axis) d.along = w.along;
      d.axis = w.axis; d.at = w.at;
      d.along = S.cm(Math.max(w.along - room, Math.min(w.along + room, d.along)));
      return true;
    });
    return gone;
  }

  /* ---- changing a room ----------------------------------------------------- */
  function rebox(plan, uid, box, what) {
    var S = SP(), p = S.byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    var b = { x0: S.cm(box.x0), x1: S.cm(box.x1), z0: S.cm(box.z0), z1: S.cm(box.z1) };
    if (tooFar(b)) return { ok: false, why: S.label(p) + ' would reach more than 2 km from the middle of the plan' };
    var hit = blocker(plan, b, p.decks, uid);
    if (hit) return { ok: false, why: wouldHit(plan, S.label(p), hit, p.decks) };
    p.x0 = b.x0; p.x1 = b.x1; p.z0 = b.z0; p.z1 = b.z1;
    var gone = refit(plan, uid);
    var left = plan.doors.some(function (d) { return d.a === uid || d.b === uid; });
    /* A moved room joins what it lands against. A stretched one keeps the
     * doors it has: pulling a wall is not a request for more. */
    var made = what === 'move' || !left ? connect(plan, uid) : [];
    return { ok: true, piece: p, made: made.length, gone: gone };
  }
  function move(plan, uid, x, z) {
    var p = SP().byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    return rebox(plan, uid, { x0: x, x1: x + p.x1 - p.x0, z0: z, z1: z + p.z1 - p.z0 }, 'move');
  }
  function resize(plan, uid, box) {
    var S = SP(), p = S.byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    if (!S.resizable(plan, p.id)) return { ok: false, why: S.label(p) + ' comes in one size' };
    var least = S.doorNeeds(plan, 'door');
    /* A crawlway from a game ship is narrower than that already: it may
     * stay as narrow as it is. */
    var lw = Math.min(least, p.x1 - p.x0), ld = Math.min(least, p.z1 - p.z0);
    if (box.x1 - box.x0 < lw - EPS || box.z1 - box.z0 < ld - EPS) return { ok: false, why: S.label(p) + ' cannot be narrower than a door (' + least + ' m)' };
    return rebox(plan, uid, box, 'resize');
  }
  /* A turn about its middle. */
  function turn(plan, uid) {
    var p = SP().byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    var cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, w = p.z1 - p.z0, d = p.x1 - p.x0;
    var x = toGrid(plan, cx - w / 2), z = toGrid(plan, cz - d / 2);
    var r = rebox(plan, uid, { x0: x, x1: x + w, z0: z, z1: z + d }, 'move');
    if (r.ok) p.rot = p.rot ? 0 : 90;
    return r;
  }
  /* Another one like it, in the nearest free place beside it. */
  function copy(plan, uid) {
    var S = SP(), p = S.byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    if (S.PIECES[p.id].entry) return { ok: false, why: 'a plan has one entry, so the ' + S.label(p) + ' is not copied' };
    var w = p.x1 - p.x0, d = p.z1 - p.z0, spots = [];
    for (var n = 1; n <= 12; n++) spots.push([p.x1 + (n - 1) * w, p.z0], [p.x0 - n * w, p.z0], [p.x0, p.z1 + (n - 1) * d], [p.x0, p.z0 - n * d]);
    for (var i = 0; i < spots.length; i++) {
      var b = { x0: S.cm(spots[i][0]), x1: S.cm(spots[i][0] + w), z0: S.cm(spots[i][1]), z1: S.cm(spots[i][1] + d) };
      if (tooFar(b) || blocker(plan, b, p.decks)) continue;
      var c = { uid: 'p' + (++plan.seq), id: p.id, decks: p.decks.slice(), x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, rot: p.rot || 0 };
      if (p.name) c.name = p.name;
      plan.pieces.push(c);
      connect(plan, c.uid);
      return { ok: true, piece: c };
    }
    return { ok: false, why: 'there is no room beside the ' + S.label(p) + ' for another' };
  }

  /* ---- decks --------------------------------------------------------------- */
  /* Take a lift, a stair or a shaft from one deck to another. */
  function span(plan, uid, fromId, toId) {
    var S = SP(), p = S.byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing is selected' };
    if (!S.PIECES[p.id].joinsDecks) return { ok: false, why: S.label(p) + ' stays on one deck' };
    var ids = sorted(plan), i = ids.indexOf(fromId), j = ids.indexOf(toId);
    if (i < 0 || j < 0) return { ok: false, why: 'there is no such deck' };
    var want = ids.slice(Math.min(i, j), Math.max(i, j) + 1);
    var hit = blocker(plan, p, want, uid);
    if (hit) return { ok: false, why: wouldHit(plan, S.label(p), hit, want) };
    p.decks = want;
    refit(plan, uid);
    connect(plan, uid);
    return { ok: true, piece: p };
  }
  /* The decks a new lift can take in: the one it is put on, and each next
   * one up and down for as long as nothing is in its way. */
  function reach(plan, box, deckId) {
    var ids = sorted(plan), i = ids.indexOf(deckId), a = i, b = i;
    while (a > 0 && !blocker(plan, box, [ids[a - 1]])) a--;
    while (b < ids.length - 1 && !blocker(plan, box, [ids[b + 1]])) b++;
    return ids.slice(a, b + 1);
  }
  /* A new deck above or below `nextTo`. A lift that ended there carries on
   * to it: that is what a new deck is nearly always for. */
  function addDeck(plan, nextTo, dir) {
    var S = SP(), ids = sorted(plan), i = ids.indexOf(nextTo), gap = plan.kind === 'ship' ? 3.2 : 10;
    if (i < 0) return { ok: false, why: 'there is no such deck' };
    if (plan.decks.length >= 24) return { ok: false, why: 'a plan has 24 decks at most' };
    var y = S.deckY(plan, nextTo), far = ids[i + dir], id = S.newDeckId(plan);
    if (far !== undefined) {
      /* Between two decks: everything past it moves over by a deck. */
      plan.decks.forEach(function (d) { if (dir > 0 ? d.y < y - EPS : d.y > y + EPS) d.y = S.cm(d.y - dir * gap); });
    }
    plan.decks.push({ id: id, y: S.cm(y - dir * gap) });
    var carried = 0;
    plan.pieces.forEach(function (p) {
      if (!S.PIECES[p.id].joinsDecks || p.decks.indexOf(nextTo) < 0) return;
      /* Through it, if it passes; to it, if it was the last deck it had. */
      var passes = far !== undefined && p.decks.indexOf(far) >= 0;
      if (passes || far === undefined) { p.decks.push(id); carried++; }
    });
    var ord = sorted(plan);
    plan.pieces.forEach(function (p) { p.decks.sort(function (a, b) { return ord.indexOf(a) - ord.indexOf(b); }); });
    return { ok: true, id: id, carried: carried };
  }
  function removeDeck(plan, id) {
    var S = SP();
    if (plan.decks.length < 2) return { ok: false, why: 'a plan needs a deck' };
    var only = plan.pieces.filter(function (p) { return p.decks.length === 1 && p.decks[0] === id; });
    if (only.length) return { ok: false, why: deckLabel(plan, id) + ' still has ' + only.length + (only.length === 1 ? ' room' : ' rooms') + ' on it - delete or move them first' };
    plan.pieces.forEach(function (p) { p.decks = p.decks.filter(function (k) { return k !== id; }); });
    plan.decks = plan.decks.filter(function (d) { return d.id !== id; });
    plan.pieces.forEach(function (p) { refit(plan, p.uid); });
    return { ok: true };
  }
  /* Where a ladder between two rooms can stand, nearest (x, z): inside both,
   * 0.4 m off the walls. A game ship's inclined ladders come up a few metres
   * from where they went down (navaldeck.js), so rooms up to 3 m apart in
   * plan still count, and it stands in the first. */
  function ladderSpot(a, b, x, z) {
    var S = SP(), m = 0.4;
    function fit(p0, p1, q0, q1, v) {
      var lo = Math.max(p0, q0), hi = Math.min(p1, q1);
      if (hi - lo >= 2 * m) return Math.max(lo + m, Math.min(hi - m, v));
      if (lo - hi > 3) return null;
      return Math.max(p0 + Math.min(m, (p1 - p0) / 2), Math.min(p1 - Math.min(m, (p1 - p0) / 2), v));
    }
    var fx = fit(a.x0, a.x1, b.x0, b.x1, x), fz = fit(a.z0, a.z1, b.z0, b.z1, z);
    return fx === null || fz === null ? null : { x: S.cm(fx), z: S.cm(fz) };
  }
  /* A ladder at (x, z) from the room there to the one `dir` decks below. */
  function ladder(plan, x, z, deckId, dir) {
    var S = SP(), ids = sorted(plan), j = ids.indexOf(deckId) + dir;
    function here(dk) {
      return plan.pieces.filter(function (p) { return S.isWalk(p) && p.decks.indexOf(dk) >= 0 && x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1; })[0];
    }
    var a = here(deckId);
    if (!a) return { ok: false, why: 'a ladder stands in a room - click inside one' };
    if (j < 0 || j >= ids.length) return { ok: false, why: 'there is no deck ' + (dir > 0 ? 'below' : 'above') + ' this one' };
    var b = here(ids[j]);
    if (!b) return { ok: false, why: 'there is no room ' + (dir > 0 ? 'under' : 'over') + ' that spot on ' + deckLabel(plan, ids[j]) };
    if (a === b) return { ok: false, why: S.label(a) + ' already runs through both decks' };
    var at = ladderSpot(a, b, x, z);
    return S.addLadder(plan, a.uid, b.uid, at.x, at.z);
  }

  /* ---- hallways -------------------------------------------------------------
   * The shortest way from one room's wall to another's for a hallway `width`
   * wide, round everything on the deck, with few turns. The middle line runs
   * on the lines that matter - beside each wall, and through each room's
   * middle - so the grid is as fine as the plan is and no finer. Answers
   * the hallway as boxes, each ending against the next. */
  function route(plan, uidA, uidB, width, deckId) {
    var S = SP(), a = S.byUid(plan, uidA), b = S.byUid(plan, uidB), h = width / 2;
    if (!a || !b || a === b) return { ok: false, why: 'a hallway needs a room at each end' };
    if (!onDecks(a, [deckId]) || !onDecks(b, [deckId])) return { ok: false, why: 'both rooms have to be on this deck' };
    if (S.sharedWall(a, b, S.doorNeeds(plan, 'door'))) return { ok: false, why: 'those two already touch - a door joins them' };
    var solid = others(plan, [deckId]), need = S.doorNeeds(plan, 'door');
    function clear(x0, x1, z0, z1) {
      for (var i = 0; i < solid.length; i++) { var o = solid[i]; if (x0 < o.x1 - EPS && o.x0 < x1 - EPS && z0 < o.z1 - EPS && o.z0 < z1 - EPS) return false; }
      return true;
    }
    function lines(k0, k1) {
      var seen = {}, out = [];
      function add(v) { v = S.cm(v); if (!seen[v]) { seen[v] = 1; out.push(v); } }
      solid.forEach(function (o) { add(o[k0] - h); add(o[k1] + h); });
      [a, b].forEach(function (o) { add((o[k0] + o[k1]) / 2); add(o[k0] + need - h); add(o[k1] - need + h); add(o[k0] + h); add(o[k1] - h); });
      /* Where the two face each other, the middle of what they share. */
      var lo = Math.max(a[k0], b[k0]), hi = Math.min(a[k1], b[k1]);
      if (hi - lo >= need) add((lo + hi) / 2);
      return out.sort(function (p, q) { return p - q; });
    }
    var X = lines('x0', 'x1'), Z = lines('z0', 'z1'), nx = X.length, nz = Z.length;
    /* A line crosses a room's wall if a door fits where the hallway meets it. */
    function meets(o, k0, k1, v) { return Math.min(o[k1], v + h) - Math.max(o[k0], v - h) >= need - EPS; }
    var DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1], N = nx * nz * 4;
    var dist = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    var heap = [];
    function push(c, n) { var i = heap.length; heap.push([c, n]); while (i) { var u = (i - 1) >> 1; if (heap[u][0] <= heap[i][0]) break; var t = heap[u]; heap[u] = heap[i]; heap[i] = t; i = u; } }
    function pop() {
      var top = heap[0], last = heap.pop(); if (!heap.length) return top;
      heap[0] = last;
      for (var i = 0; ;) { var l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) return top; var t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; }
    }
    /* Straight across, when nothing is between: too short, perhaps, for any
     * line to cross. */
    function straight() {
      var bestS = null;
      function tryIt(box) {
        var len = Math.max(0, box.len);
        if (box.x1 - box.x0 > EPS && box.z1 - box.z0 > EPS && clear(box.x0, box.x1, box.z0, box.z1) && (!bestS || len < bestS.len)) bestS = box;
      }
      Z.forEach(function (z) { if (meets(a, 'z0', 'z1', z) && meets(b, 'z0', 'z1', z)) { var l = Math.min(a.x1, b.x1), r = Math.max(a.x0, b.x0); tryIt({ x0: l, x1: r, z0: z - h, z1: z + h, len: r - l + offMid(z, 'z0', 'z1') }); } });
      X.forEach(function (x) { if (meets(a, 'x0', 'x1', x) && meets(b, 'x0', 'x1', x)) { var l = Math.min(a.z1, b.z1), r = Math.max(a.z0, b.z0); tryIt({ x0: x - h, x1: x + h, z0: l, z1: r, len: r - l + offMid(x, 'x0', 'x1') }); } });
      return bestS;
    }
    /* Of equal ways, the one nearest the middle of the wall they share. */
    function offMid(v, k0, k1) { return Math.abs(v - (Math.max(a[k0], b[k0]) + Math.min(a[k1], b[k1])) / 2) * 0.01; }
    var st = straight();
    if (st) return { ok: true, boxes: [{ x0: S.cm(st.x0), x1: S.cm(st.x1), z0: S.cm(st.z0), z1: S.cm(st.z1) }] };

    for (var i = 0; i < nx; i++) for (var k = 0; k < nz; k++) {
      var x = X[i], z = Z[k];
      if (!clear(x - h, x + h, z - h, z + h)) continue;
      [[0, a.x1, x - h - a.x1, 'z', z], [1, a.x0, a.x0 - x - h, 'z', z], [2, a.z1, z - h - a.z1, 'x', x], [3, a.z0, a.z0 - z - h, 'x', x]].forEach(function (s) {
        if (s[2] < -EPS || !meets(a, s[3] + '0', s[3] + '1', s[4])) return;
        var dir = s[0], ok = dir === 0 ? clear(a.x1, x + h, z - h, z + h) : dir === 1 ? clear(x - h, a.x0, z - h, z + h) : dir === 2 ? clear(x - h, x + h, a.z1, z + h) : clear(x - h, x + h, z - h, a.z0);
        if (!ok) return;
        var n = (k * nx + i) * 4 + dir, c = s[2] + h;
        if (c < dist[n]) { dist[n] = c; from[n] = -2; push(c, n); }
      });
    }
    var end = null;
    while (heap.length) {
      var t = pop(), c0 = t[0], n0 = t[1];
      if (done[n0]) continue;
      if (end && c0 >= end.c) break;
      done[n0] = 1;
      var dr = n0 & 3, cell = n0 >> 2, ci = cell % nx, ck = (cell - ci) / nx, cx = X[ci], cz = Z[ck];
      for (var q = 0; q < 4; q++) {
        if ((q ^ 1) === dr) continue;                       // not straight back
        var turnCost = q === dr ? 0 : width * 2;
        /* On to the far room from here? */
        var gapTo = q === 0 ? b.x0 - cx : q === 1 ? cx - b.x1 : q === 2 ? b.z0 - cz : cz - b.z1;
        if (gapTo >= h - EPS && meets(b, q < 2 ? 'z0' : 'x0', q < 2 ? 'z1' : 'x1', q < 2 ? cz : cx)) {
          var okB = q === 0 ? clear(cx - h, b.x0, cz - h, cz + h) : q === 1 ? clear(b.x1, cx + h, cz - h, cz + h) : q === 2 ? clear(cx - h, cx + h, cz - h, b.z0) : clear(cx - h, cx + h, b.z1, cz + h);
          if (okB && (!end || c0 + turnCost + gapTo < end.c)) end = { c: c0 + turnCost + gapTo, n: n0, dir: q };
        }
        var ni = ci + DX[q], nk = ck + DZ[q];
        if (ni < 0 || nk < 0 || ni >= nx || nk >= nz) continue;
        var tx = X[ni], tz = Z[nk], n1 = (nk * nx + ni) * 4 + q;
        if (done[n1]) continue;
        var c1 = c0 + turnCost + Math.abs(tx - cx) + Math.abs(tz - cz);
        if (c1 >= dist[n1] || !clear(Math.min(cx, tx) - h, Math.max(cx, tx) + h, Math.min(cz, tz) - h, Math.max(cz, tz) + h)) continue;
        dist[n1] = c1; from[n1] = n0; push(c1, n1);
      }
    }
    if (!end) return { ok: false, why: 'there is no way through for a hallway ' + S.cm(width) + ' m wide from the ' + S.label(a) + ' to the ' + S.label(b) };
    /* Back along it: the corners, then a box for each straight. */
    var pts = [];
    for (var n2 = end.n; n2 >= 0; n2 = from[n2]) { var c2 = n2 >> 2, i2 = c2 % nx; pts.push({ x: X[i2], z: Z[(c2 - i2) / nx], dir: n2 & 3 }); }
    pts.reverse();
    var legs = [], cur = { dir: pts[0].dir, a: pts[0], b: pts[0] };
    for (var m = 1; m < pts.length; m++) {
      if (pts[m].dir === cur.dir) cur.b = pts[m];
      else { legs.push(cur); cur = { dir: pts[m].dir, a: pts[m - 1], b: pts[m] }; }
    }
    legs.push(cur);
    if (end.dir !== cur.dir) legs.push({ dir: end.dir, a: cur.b, b: cur.b });
    var boxes = legs.map(function (g, li) {
      var first = li === 0, last = li === legs.length - 1;
      /* A leg owns the corner it ends on; the next starts at its edge. */
      var bx = { x0: Math.min(g.a.x, g.b.x) - h, x1: Math.max(g.a.x, g.b.x) + h, z0: Math.min(g.a.z, g.b.z) - h, z1: Math.max(g.a.z, g.b.z) + h };
      var back = g.dir === 0 ? 'x0' : g.dir === 1 ? 'x1' : g.dir === 2 ? 'z0' : 'z1', fore = g.dir === 0 ? 'x1' : g.dir === 1 ? 'x0' : g.dir === 2 ? 'z1' : 'z0';
      if (first) bx[back] = a[fore];
      else bx[back] = g.a[g.dir < 2 ? 'x' : 'z'] + (g.dir % 2 ? -h : h);
      if (last) bx[fore] = b[back];
      Object.keys(bx).forEach(function (key) { bx[key] = S.cm(bx[key]); });
      return bx;
    }).filter(function (q2) { return q2.x1 - q2.x0 > EPS && q2.z1 - q2.z0 > EPS; });
    return { ok: true, boxes: boxes };
  }
  /* Lay it: the boxes as hallways, a door at each end and between legs. */
  function hallway(plan, uidA, uidB, width, deckId, pieceId) {
    var S = SP(), r = route(plan, uidA, uidB, width, deckId);
    if (!r.ok) return r;
    var before = { pieces: plan.pieces.slice(), doors: plan.doors.slice(), seq: plan.seq }, uids = [], chain = [uidA], bad = null;
    r.boxes.forEach(function (b) {
      var p = { uid: 'p' + (++plan.seq), id: pieceId || 'spine', decks: [deckId], x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, rot: 0, name: 'Hallway' };
      if (tooFar(p) || blocker(plan, p, [deckId])) bad = p;
      plan.pieces.push(p); uids.push(p.uid); chain.push(p.uid);
    });
    chain.push(uidB);
    for (var i = 1; i < chain.length && !bad; i++) { var d = S.addDoor(plan, chain[i - 1], chain[i], 'door'); if (!d.ok) bad = d; }
    if (bad) {
      plan.pieces = before.pieces; plan.doors = before.doors; plan.seq = before.seq;
      return { ok: false, why: 'no hallway fits between those two' };
    }
    /* And the rooms it runs past that had no door. */
    uids.forEach(function (u) { connect(plan, u); });
    return { ok: true, uids: uids };
  }

  var PlanEdit = {
    step: step, toGrid: toGrid, sorted: sorted, deckLabel: deckLabel, blocker: blocker, snap: snap, touching: touching,
    connect: connect, refit: refit, isWay: isWay, move: move, resize: resize, turn: turn, copy: copy, boxOf: boxOf,
    span: span, reach: reach, addDeck: addDeck, removeDeck: removeDeck, ladder: ladder, ladderSpot: ladderSpot,
    route: route, hallway: hallway
  };
  global.PlanEdit = PlanEdit;
  if (typeof module !== 'undefined' && module.exports) module.exports = PlanEdit;
})(typeof window !== 'undefined' ? window : this);
