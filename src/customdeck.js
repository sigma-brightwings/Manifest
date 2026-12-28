/* customdeck.js - a ship built from a design: her rooms and her outside
 * (2026-12-28).
 *
 * The designer's plan (stationplans.js) is boxes on decks. This turns one
 * into what the rest of the game reads for a ship: the deck plan you walk
 * (the shape shipdeck.js makes), a mesh of her rooms, and a hull model in
 * the format of hulls.js. Astra decided a custom ship's outside is made
 * from her rooms, so the hull here is the rooms with plating round them.
 *
 * THE GLASS NOSE. Every cockpit in the game is one piece of machinery: the
 * panes, the screens and the seat are placed for the eye that sits there.
 * A design gets that same nose, standing in front of the cockpit room she
 * drew and joined to it by an archway. So nothing else may stand there
 * (noseBox, which the designer draws and customhull.js checks).
 *
 * COORDINATES. The plan's metres go into the cockpit's: x from the middle
 * of the cockpit room, z back from the nose's bulkhead, y up from the
 * pilot's eye. Plan boxes run to the middle of the walls; rooms here are
 * their insides, HALF a wall in on every side, as shipdeck.js has them.
 *
 * Everything is worked out from the plan alone, so one design is one ship
 * wherever and whenever she is loaded (doctrine 2).
 */
(function (global) {
  'use strict';
  var HALF = 0.08;
  var PLATE = 0.35;                // m of hull outside a room's wall
  var CELL = 0.2;                  // m the plating is rounded out to
  var LEG = 1.6;                   // m from her belly to her feet as modelled
  var LIFT = 0.5;                  // m more render.js stands a geared hull up (GEAR_LIFT)
  var GAP = 0.25;                  // m of deck between one ceiling and the next floor
  var NOSE_HW = 2.1, NOSE_LEN = 3.6;   // what the glass nose needs clear, m

  /* What each piece is aboard: the kind the rest of the game knows it by
   * (the crew find their bunks and their galley by these), how high, and
   * what stands in it (FIT). */
  var AS = {
    cockpit: ['bridgedeck', 2.3], bridge: ['bridgedeck', 2.4], spine: ['passage', 2.25], junction: ['passage', 2.25],
    vestibule: ['passage', 2.25], service: ['passage', 2.25], catwalk: ['passage', 2.25], tram: ['passage', 2.4], airlock: ['airlock', 2.3],
    quarters: ['quarters', 2.25], cargo: ['cargo', 2.9], hangar: ['cargo', 4], lifesupport: ['lifesupport', 2.25],
    engine: ['engine', 2.7], 'ship:medbay': ['medbay', 2.25], 'ship:radio': ['radio', 2.25], 'ship:fleet': ['fleet', 2.25],
    reactor: ['naval', 2.9], reactorctl: ['naval', 2.4], lift: ['naval', 2.25], cargolift: ['naval', 2.4], crewelevator: ['naval', 2.25], stairs: ['naval', 2.25]
  };
  var LOW = 2.2;                   // m, the least a deck may be from floor to ceiling
  function SP() { return global.StationPlans; }
  function cm(v) { return Math.round(v * 1000) / 1000; }
  function sortedDecks(plan) { return plan.decks.slice().sort(function (a, b) { return b.y - a.y; }); }
  function one(plan, id) { return plan.pieces.filter(function (p) { return p.id === id; })[0] || null; }
  function overlap(a, b, m) { return a.x0 < b.x1 - m && b.x0 < a.x1 - m && a.z0 < b.z1 - m && b.z0 < a.z1 - m; }

  /* Where the glass nose stands, in the plan's metres. */
  function noseBox(plan) {
    var c = one(plan, 'cockpit');
    if (!c) return null;
    var x = (c.x0 + c.x1) / 2;
    return { x0: x - NOSE_HW, x1: x + NOSE_HW, z0: c.z1, z1: c.z1 + NOSE_LEN, deck: c.decks[0] };
  }

  /* How high a room can be: its own height, or what the deck over it leaves. */
  function headroom(plan, p, dk) {
    var y = SP().deckY(plan, dk), h = (AS[p.id] || ['naval', 2.25])[1];
    plan.pieces.forEach(function (q) {
      if (q === p || !SP().isWalk(q) || !overlap(p, q, 0.05)) return;
      q.decks.forEach(function (k) { var d = SP().deckY(plan, k) - y; if (d > 0.01) h = Math.min(h, d - GAP); });
    });
    p.decks.forEach(function (k) { var d = SP().deckY(plan, k) - y; if (d > 0.01) h = Math.min(h, d - GAP); });
    return h;
  }

  /* ---- the way out -------------------------------------------------------
   * The well in the airlock's floor, and what comes down through it: a ramp
   * or a stair where the room aft of its door is long enough, a platform
   * otherwise. `lk` is the inside of the room, `d` its inner door. Null if
   * the room is too small for either. */
  var LAND = 0.95, RIM = 0.15;
  function wayOut(lk, d, drop, size) {
    var SD = global.ShipDeck, w = lk.x1 - lk.x0, near = d.axis === 'x' ? d.zc - d.hw - 0.15 : d.wall[1] <= lk.z0 + 1e-3 ? null : lk.z1 - LAND;
    var hw = Math.min(0.75, w / 2 - RIM);
    if (near !== null && hw >= 0.5) {
      var len = near - lk.z0 - RIM, r = len > 1.6 ? SD.rampShape(drop, size, len) : null;
      if (r && r.mode !== 'lift') return shape(r, (lk.x0 + lk.x1) / 2, Math.min(hw, r.hw), near);
    }
    /* A platform: whichever side of the door it stands off leaves the most. */
    var b = { x0: lk.x0 + RIM, x1: lk.x1 - RIM, z0: lk.z0 + RIM, z1: lk.z1 - RIM };
    if (d.axis === 'x') { if (d.wall[0] >= lk.x1 - 1e-3) b.x1 = lk.x1 - LAND; else b.x0 = lk.x0 + LAND; }
    else if (d.wall[0] >= lk.z1 - 1e-3) b.z1 = lk.z1 - LAND; else b.z0 = lk.z0 + LAND;
    if (d.axis === 'x') {
      var c = { x0: lk.x0 + RIM, x1: lk.x1 - RIM, z0: lk.z0 + RIM, z1: d.zc - d.hw - 0.2 }, c2 = { x0: c.x0, x1: c.x1, z0: d.zc + d.hw + 0.2, z1: lk.z1 - RIM };
      [c, c2].forEach(function (q) { if (fits(q) && (!fits(b) || area(q) > area(b))) b = q; });
    }
    if (!fits(b)) return null;
    var L = Math.min(2.6, b.z1 - b.z0), W = Math.min(1.1, (b.x1 - b.x0) / 2);
    return shape({ mode: 'lift', len: L, angle: 0, drop: drop }, (b.x0 + b.x1) / 2, W, b.z1);
  }
  function fits(b) { return b.x1 - b.x0 >= 0.95 && b.z1 - b.z0 >= 0.95; }
  function area(b) { return (b.x1 - b.x0) * (b.z1 - b.z0); }
  function shape(r, xc, hw, hinge) {
    return { room: 'airlock', xc: xc, hw: hw, x0: xc - hw, x1: xc + hw, hinge: hinge, len: r.len, foot: hinge - r.len,
             angle: r.angle, mode: r.mode, drop: r.drop, run: r.mode === 'lift' ? 0 : r.len * Math.cos(r.angle) };
  }

  /* ---- the rooms ---------------------------------------------------------
   * { rooms, doors, decks: [{ key, y, name }], lock, cock, dropped } in the
   * cockpit's metres. `g` is render.js cockpitGeometry. */
  function lay(plan, g) {
    var ck = one(plan, 'cockpit'), al = one(plan, 'airlock');
    if (!ck || !al) return null;
    var ids = sortedDecks(plan), cx = (ck.x0 + ck.x1) / 2, dz = g.bulkZ - HALF - ck.z1, y0 = SP().deckY(plan, ck.decks[0]);
    var key = {}, decks = ids.map(function (d, i) {
      key[d.id] = ids.length === 1 ? 'main' : d.id === ck.decks[0] ? 'bridge' : d.id === al.decks[0] ? 'main' : 'deck' + (i + 1);
      return { id: d.id, key: key[d.id], y: cm(g.floorY + d.y - y0), name: d.name || 'Deck ' + (i + 1) };
    });
    var rooms = [], doors = [], at = {}, dropped = [], taken = {};
    plan.pieces.forEach(function (p) {
      if (!SP().isWalk(p)) return;
      var as = AS[p.id] || ['naval', 2.25];
      p.decks.forEach(function (dk) {
        var id = p === ck ? 'helm' : p === al ? 'airlock' : p.decks.length > 1 && !taken[key[dk]] ? 'lift-' + key[dk] : p.uid + (p.decks.length > 1 ? '-' + key[dk] : '');
        if (id === 'lift-' + key[dk]) taken[key[dk]] = 1;
        var r = { id: id, kind: as[0], sub: as[0] === 'naval' ? p.id : as[0], plain: true, piece: p.id, uid: p.uid, deck: key[dk],
                  x0: cm(p.x0 - cx + HALF), x1: cm(p.x1 - cx - HALF), z0: cm(p.z0 + dz + HALF), z1: cm(p.z1 + dz - HALF),
                  y0: 0, y1: cm(headroom(plan, p, dk)), label: p.name || SP().PIECES[p.id].label };
        if (p === ck) r.nose = true;
        rooms.push(r); at[p.uid + '/' + dk] = r;
      });
    });
    var floor = {};
    decks.forEach(function (d) { floor[d.key] = d.y; });
    plan.doors.forEach(function (q, i) {
      if (q.axis === 'y') return;
      var pa = SP().byUid(plan, q.a), dk = pa && pa.decks.filter(function (k) { return at[q.a + '/' + k] && at[q.b + '/' + k]; });
      if (!dk || !dk.length) return;
      dk.forEach(function (k) {
        var a = at[q.a + '/' + k], b = at[q.b + '/' + k], X = q.axis === 'x', lo = X ? 'x' : 'z', o = X ? 'z' : 'x';
        if (a[lo + '0'] > b[lo + '0']) { var t = a; a = b; b = t; }
        var s0 = Math.max(a[o + '0'], b[o + '0']), s1 = Math.min(a[o + '1'], b[o + '1']);
        var hw = Math.min(global.ShipDeck.DOOR_HW, (s1 - s0) / 2 - 0.02);
        if (hw < 0.36) { dropped.push(q); return; }
        var c = Math.max(s0 + hw + 0.02, Math.min(s1 - hw - 0.02, q.along + (X ? dz : -cx)));
        var isLock = a.id === 'airlock' || b.id === 'airlock';
        var d = { id: isLock ? 'lock' : 'd' + i + (dk.length > 1 ? '-' + key[k] : ''), a: a.id, b: b.id, axis: q.axis, at: a[lo + '1'], w: 2 * hw, h: global.ShipDeck.DOOR_H, hw: hw,
                  wall: [a[lo + '1'], b[lo + '0']], slide: true, open: 0, shut: true, naval: true, deck: key[k],
                  label: isLock ? 'Airlock door' : (a.kind === 'passage' ? b : a).label + ' door', yOff: cm(floor[key[k]] - g.floorY) };
        if (isLock) d.seal = true;
        if (X) { d.zc = c; d.z0 = c - hw; d.z1 = c + hw; d.x0 = d.wall[0] - 0.8; d.x1 = d.wall[1] + 0.8; d.side = c < 0 ? -1 : 1; }
        else { d.xc = c; d.x0 = c - hw; d.x1 = c + hw; d.z0 = d.wall[0] - 0.8; d.z1 = d.wall[1] + 0.8; }
        doors.push(d);
      });
    });
    return { rooms: rooms, doors: doors, decks: decks, floor: floor, key: key, dx: -cx, dz: dz, dropped: dropped,
             lock: at[al.uid + '/' + al.decks[0]], cock: at[ck.uid + '/' + ck.decks[0]], lockDoor: doors.filter(function (d) { return d.id === 'lock'; })[0] || null };
  }

  /* How far her airlock's deck stands over the ground, legs down. */
  function dropOf(L) {
    var low = Math.min.apply(null, L.decks.map(function (d) { return d.y; }));
    return L.floor[L.lock.deck] - (low - PLATE - LEG) + LIFT;
  }

  /* ---- what stands in them -----------------------------------------------
   * [length along the wall, depth, height, colour, item, floor clear under
   * it]. Set against a wall wherever there is a run of it clear of doors
   * and ways, never where it would leave less than a person's width. */
  var FIT = {
    cockpit: [],
    bridge: [[1.2, 0.5, 0.95, 'desk'], [1.2, 0.5, 0.95, 'desk'], [0.5, 0.4, 1.7, 'rack']],
    quarters: [['bunk'], ['bunk'], ['bunk'], ['bunk'], [1.3, 0.55, 0.92, 'counter', { kind: 'galley', label: 'Galley' }, 'z0'], [0.9, 0.4, 1.9, 'locker'], [0.9, 0.4, 1.9, 'locker']],
    lifesupport: [[1.0, 0.5, 1.0, 'desk', { kind: 'lifesupport', label: 'Life support console' }], [1.1, 0.5, 1.8, 'tank'], [0.7, 0.45, 1.8, 'tank']],
    'ship:radio': [[0.8, 0.45, 1.0, 'desk', { kind: 'radio', label: 'FTL radio' }], [0.5, 0.4, 1.7, 'rack']],
    'ship:fleet': [[1.4, 0.55, 0.95, 'desk', { kind: 'station', role: 'fleet', label: 'Fleet desk' }], [0.5, 0.4, 1.7, 'rack']],
    engine: [[0.9, 0.5, 1.0, 'desk', { kind: 'engine', label: 'Drive console' }, 'z0'], [1.8, 0.9, 1.7, 'drive'], [1.8, 0.9, 1.7, 'drive']],
    reactor: [[1.8, 1.5, 2.1, 'core'], [0.9, 0.45, 1.8, 'tank']],
    reactorctl: [[1.4, 0.5, 1.0, 'desk', { kind: 'engine', label: 'Reactor console' }, 'z0'], [0.6, 0.4, 1.7, 'rack']],
    'ship:medbay': [[2.0, 0.85, 0.75, 'bed'], [0.9, 0.42, 1.9, 'cabinet', { kind: 'medcab', label: 'Medical cabinet' }]],
    cargo: [[0.6, 0.4, 1.15, 'desk', { kind: 'cargo', label: 'Cargo manifest' }]],
    hangar: [[0.6, 0.4, 1.15, 'desk', { kind: 'cargo', label: 'Cargo manifest' }]],
    'ship:mess': [[1.6, 0.6, 0.92, 'counter', { kind: 'galley', label: 'Galley' }, 'z0'], [1.6, 0.75, 0.75, 'table'], [1.6, 0.75, 0.75, 'table']],
    'ship:lounge': [[1.9, 0.75, 0.45, 'sofa'], [1.9, 0.75, 0.45, 'sofa'], [0.9, 0.5, 0.92, 'counter']],
    'ship:office': [[1.4, 0.65, 0.76, 'table'], [0.8, 0.4, 1.9, 'cabinet']],
    'ship:stores': [[1.2, 0.5, 1.9, 'locker'], [1.2, 0.5, 1.9, 'locker'], [1.2, 0.5, 1.9, 'locker']],
    'ship:workshop': [[1.8, 0.65, 0.92, 'counter'], [0.8, 0.45, 1.9, 'locker'], [0.8, 0.45, 1.9, 'cabinet']],
    'ship:magazine': [[1.5, 0.55, 1.6, 'rack'], [1.5, 0.55, 1.6, 'rack'], [1.5, 0.55, 1.6, 'rack']]
  };
  var MODULE = [[0.9, 0.5, 1.7, 'rack'], [0.7, 0.45, 1.0, 'desk']];
  function clearOf(r, b, keep) {
    return keep.every(function (k) { return b.x1 <= k.x0 || b.x0 >= k.x1 || b.z1 <= k.z0 || b.z0 >= k.z1; });
  }
  /* A box `len` by `dep` against one of the room's walls, or null. */
  function spotFor(r, len, dep, keep, only, way, okay) {
    var W = r.x1 - r.x0, D = r.z1 - r.z0, sides = (only ? [only] : []).concat(W < D ? ['x0', 'x1', 'z0', 'z1'] : ['z0', 'z1', 'x0', 'x1']);
    for (var i = 0; i < sides.length; i++) {
      var s = sides[i], alongX = s.charAt(0) === 'z', run = alongX ? W : D, across = alongX ? D : W;
      if (run < len + 0.04 || across - dep < (way || 0.8)) continue;
      for (var u = 0.02; u <= run - len - 0.02 + 1e-9; u += 0.1) {
        var a = (alongX ? r.x0 : r.z0) + u, f = r[s], g = s.charAt(1) === '0' ? f + dep : f - dep, lo = Math.min(f, g), hi = Math.max(f, g);
        var b = alongX ? { x0: a, x1: a + len, z0: lo, z1: hi, side: s } : { x0: lo, x1: hi, z0: a, z1: a + len, side: s };
        if (clearOf(r, b, keep) && (!okay || okay(b))) return b;
      }
    }
    return null;
  }
  /* Where you stand to use it, and which way you face. */
  function front(b) {
    var x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
    return b.side === 'x0' ? { x: b.x1 + 0.35, z: z, yaw: -Math.PI / 2 } : b.side === 'x1' ? { x: b.x0 - 0.35, z: z, yaw: Math.PI / 2 }
         : b.side === 'z0' ? { x: x, z: b.z1 + 0.35, yaw: Math.PI } : { x: x, z: b.z0 - 0.35, yaw: 0 };
  }
  function furnish(L, r, ways, out, load) {
    var keep = [];
    L.doors.concat(r.nose ? [{ axis: 'z', deck: r.deck, xc: 0, hw: 0.45, wall: [r.z1, r.z1 + 0.16], a: r.id }] : []).forEach(function (d) {
      if (d.deck !== r.deck || (d.a !== r.id && d.b !== r.id)) return;
      if (d.axis === 'x') keep.push({ x0: d.wall[0] - 0.9, x1: d.wall[1] + 0.9, z0: d.zc - d.hw - 0.1, z1: d.zc + d.hw + 0.1 });
      else keep.push({ x0: d.xc - d.hw - 0.1, x1: d.xc + d.hw + 0.1, z0: d.wall[0] - 0.9, z1: d.wall[1] + 0.9 });
    });
    ways.forEach(function (w) { if (w.deck === r.deck) keep.push({ x0: w.x - 0.55, x1: w.x + 0.55, z0: w.z - 0.55, z1: w.z + 0.55 }); });
    /* Does the room still hang together with this in it: from its first door
     * to every other, to each ladder and lift panel, and to where you stand
     * at each console? On a grid, as wide as a person. */
    var BODY = 0.31, need = [], solid = [];
    L.doors.concat(r.nose ? [{ axis: 'z', deck: r.deck, xc: 0, wall: [r.z1, r.z1], a: r.id }] : []).forEach(function (d) {
      if (d.deck !== r.deck || (d.a !== r.id && d.b !== r.id)) return;
      var in1 = d.a === r.id ? -1 : 1, w = d.a === r.id ? d.wall[0] : d.wall[1];
      need.push(d.axis === 'x' ? [w + in1 * 0.35, d.zc] : [d.xc, w + in1 * 0.35]);
    });
    ways.forEach(function (w) { if (w.deck === r.deck && w.x > r.x0 && w.x < r.x1 && w.z > r.z0 && w.z < r.z1) need.push([w.x, w.z]); });
    var NX = Math.max(1, Math.round((r.x1 - r.x0) / 0.12)), NZ = Math.max(1, Math.round((r.z1 - r.z0) / 0.12)), DX = (r.x1 - r.x0) / NX, DZ = (r.z1 - r.z0) / NZ;
    function okay(b) {
      if (!need.length) return true;
      var all = solid.concat([b]), seen = new Uint8Array((NX + 1) * (NZ + 1)), q = [], f = front(b);
      function free(i, j) {
        var x = r.x0 + i * DX, z = r.z0 + j * DZ;
        if (x < r.x0 + BODY || x > r.x1 - BODY || z < r.z0 + BODY || z > r.z1 - BODY) return false;
        return all.every(function (o) { return x <= o.x0 - BODY || x >= o.x1 + BODY || z <= o.z0 - BODY || z >= o.z1 + BODY; });
      }
      function near(p, fn) { for (var i = 0; i <= NX; i++) for (var j = 0; j <= NZ; j++) if (Math.hypot(r.x0 + i * DX - p[0], r.z0 + j * DZ - p[1]) < 0.3 && fn(i, j)) return true; return false; }
      near(need[0], function (i, j) { if (free(i, j)) { seen[i + (NX + 1) * j] = 1; q.push(i, j); return true; } });
      while (q.length) {
        var j = q.pop(), i = q.pop();
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (s) { var a = i + s[0], c = j + s[1]; if (a < 0 || c < 0 || a > NX || c > NZ || seen[a + (NX + 1) * c] || !free(a, c)) return; seen[a + (NX + 1) * c] = 1; q.push(a, c); });
      }
      return need.concat([[f.x, f.z]]).every(function (p) { return near(p, function (i, j) { return !!seen[i + (NX + 1) * j]; }); });
    }
    function put(b, h, look, item) {
      solid.push(b); if (item) need.push([front(b).x, front(b).z]);
      b.y0 = 0; b.y1 = Math.min(h, r.y1 - 0.15); b.look = look; b.room = r.id; b.deck = r.deck;
      out.boxes.push(b);
      keep.push({ x0: b.x0 - 0.02, x1: b.x1 + 0.02, z0: b.z0 - 0.02, z1: b.z1 + 0.02 });
      /* And room to stand at it, so the next thing is not put on your feet. */
      var f = front(b), cnt = [b.x0, b.z0, b.x1, b.z1];
      if (item) {
        keep.push({ x0: f.x - 0.3, x1: f.x + 0.3, z0: f.z - 0.3, z1: f.z + 0.3 });
        var it = { x: f.x, z: f.z, yaw: f.yaw, deck: r.deck, counter: cnt };
        for (var k in item) it[k] = item[k];
        out.items.push(it);
        if (it.kind === 'station') it.stand = true;
        return it;
      }
      out.items.push({ kind: 'console', silent: true, label: '', x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, deck: r.deck, counter: cnt });
      return null;
    }
    (FIT[r.piece] || (/^(ship:|mod:)/.test(r.piece) && r.piece !== 'ship:compartment' ? MODULE : [])).forEach(function (q) {
      if (q[0] === 'bunk') {
        var bk = spotFor(r, 2.0, 0.85, keep, null, 0, okay);
        if (!bk) return;
        put(bk, 1.6, 'bunk');
        if (bk.side.charAt(0) === 'x') out.bunks.push({ x0: bk.x0, x1: bk.x1, z0: bk.z0, z1: bk.z1, inboard: bk.side === 'x1', two: true, deck: r.deck });
        return;
      }
      var b = spotFor(r, q[0], q[1], keep, q[5], 0, okay);
      /* A small room gets a small console, against whatever wall is left. */
      if (!b && q[4]) b = spotFor(r, Math.min(0.6, q[0]), 0.28, keep, q[5], 0.64, okay);
      if (!b && q[4] && q[4].kind !== 'galley') (out.starved = out.starved || []).push(r);
      if (b) { var it = put(b, q[2], q[3], q[4]); if (it && it.kind === 'station') out.fleet = { room: r.id, console: it }; }
    });
    /* What is in the hold, as crates: a stack for each share of it. */
    if (r.kind === 'cargo' && load > 0) {
      var most = Math.floor((r.x1 - r.x0) * (r.z1 - r.z0) / 2.6), n = Math.max(1, Math.round(most * Math.min(1, load)));
      for (var i = 0; i < n; i++) { var c = spotFor(r, 1.1, 1.0, keep, null, 0, okay); if (!c) break; put(c, r.y1 > 2.5 && i % 3 !== 2 ? 2.1 : 1.05, 'crate'); }
    }
  }

  /* The rooms with no wall free for the console they are there for. */
  function starved(L, ways) {
    var got = { items: [], boxes: [], bunks: [], starved: [] };
    L.rooms.forEach(function (r) { if (r.id !== 'airlock') furnish(L, r, ways || [], got, 0); });
    return got.starved;
  }

  /* ---- the deck plan ----------------------------------------------------- */
  function deckPlan(plan, g, base, opts) {
    var L = lay(plan, g), SD = global.ShipDeck;
    if (!L || !L.lockDoor) return null;
    opts = opts || {};
    var lk = L.lock, ld = L.lockDoor, rp = wayOut(lk, ld, dropOf(L), opts.size || 'S');
    if (!rp) return null;
    rp.room = lk.id;
    var ckRoom = base.rooms[0], bay = base.rooms[0], items = [], ways = [], ckKey = L.cock.deck;
    var glass = {}; for (var k in ckRoom) glass[k] = ckRoom[k];
    glass.id = 'cockpit'; glass.deck = ckKey; glass.z0 = g.bulkZ; glass.y0 = 0;
    var arch = { id: 'bridge', a: 'cockpit', b: L.cock.id, axis: 'z', at: g.bulkZ, w: 2 * SD.DOOR_HW, h: SD.DOOR_H, hw: SD.DOOR_HW, xc: 0,
                 x0: -SD.DOOR_HW, x1: SD.DOOR_HW, z0: g.bulkZ - 0.96, z1: g.bulkZ + 0.8, wall: [g.bulkZ - 0.16, g.bulkZ], arch: true, open: 1, shut: false, label: 'Cockpit', deck: ckKey, yOff: 0 };
    /* The seat, the dash and the screens' consoles, as the game sets them. */
    base.items.forEach(function (it) {
      if (it.z < g.bulkZ - 0.05 || ['seat', 'dash', 'console', 'medkit', 'station'].indexOf(it.kind) < 0) return;
      var c = {}; for (var q in it) c[q] = it[q];
      c.deck = ckKey; items.push(c);
    });
    /* The ways between decks: a ladder where it is drawn, a panel in a lift. */
    var order = L.decks.map(function (d) { return d.key; });
    plan.doors.forEach(function (q) {
      if (q.axis !== 'y') return;
      var a = SP().byUid(plan, q.a), b = SP().byUid(plan, q.b), x = q.at + L.dx, z = q.along + L.dz;
      for (var i = 0; i + 1 < L.decks.length; i++) {
        var hi = L.decks[i], lo = L.decks[i + 1], on = function (p, d) { return p.decks.indexOf(d.id) >= 0; };
        if (!((on(a, hi) && on(b, lo)) || (on(b, hi) && on(a, lo)))) continue;
        var dy = hi.y - lo.y;
        [[lo, hi, true], [hi, lo, false]].forEach(function (w) {
          ways.push({ kind: 'climb', via: 'scuttle', up: w[2], x: x, z: z, tx: x, tz: z, to: w[1].key, deck: w[0].key, dy: w[2] ? dy : -dy,
                      label: (w[2] ? '\u25B2  Ladder up' : '\u25BC  Ladder down') + '  \u00B7  ' + w[1].name });
        });
        return;
      }
    });
    var panels = [], decks = {};
    plan.pieces.forEach(function (p) {
      if (!SP().PIECES[p.id].joinsDecks || !SP().isWalk(p) || p.decks.length < 2) return;
      var stops = L.rooms.filter(function (r) { return r.uid === p.uid; }).sort(function (a, b) { return order.indexOf(a.deck) - order.indexOf(b.deck); });
      var used = { x0: 0, x1: 0, z0: 0, z1: 0 };
      stops.forEach(function (r) {
        L.doors.forEach(function (d) {
          if (d.deck !== r.deck || (d.a !== r.id && d.b !== r.id)) return;
          used[d.axis + (Math.abs((d.wall[0] + d.wall[1]) / 2 - r[d.axis + '0']) < 0.2 ? '0' : '1')]++;
        });
      });
      var side = Object.keys(used).sort(function (a, b) { return used[a] - used[b]; })[0], word = p.id === 'stairs' ? 'Stairs' : 'Lift';
      stops.forEach(function (r, i) {
        var mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2, X = side.charAt(0) === 'x', into = side.charAt(1) === '0' ? 1 : -1;
        var n = Math.min(0.25, (X ? r.z1 - r.z0 : r.x1 - r.x0) / 4);
        [[i - 1, true], [i + 1, false]].forEach(function (s) {
          var to = stops[s[0]];
          if (!to) return;
          var off = s[1] ? n : -n, name = L.decks[order.indexOf(to.deck)].name;
          var it = { kind: 'deckway', via: word === 'Lift' ? 'lift' : 'stairs', up: s[1], aim: true, wall: side, deck: r.deck, to: to.deck,
                     x: X ? r[side] + into * 0.25 : mx + off, z: X ? mz + off : r[side] + into * 0.25,
                     label: (s[1] ? '\u25B2  ' + word + ' up' : '\u25BC  ' + word + ' down') + '  \u00B7  ' + name, arrive: { plan: null, x: mx, z: mz } };
          ways.push(it); panels.push(it);
        });
      });
    });
    var got = { items: items, boxes: [], bunks: [], fleet: null };
    L.rooms.forEach(function (r) { if (r.id !== 'airlock') furnish(L, r, ways, got, opts.load || 0); });
    /* The airlock's own: its panel by the inner door, clear of the well. */
    var ctl = lockPanel(lk, ld, rp);
    items.push({ kind: 'hatch', x: ctl.x, z: ctl.z, label: 'Airlock controls', deck: lk.deck });
    items.push({ kind: 'ramp', x: rp.xc, z: rp.hinge - 0.35, label: rp.mode === 'lift' ? 'Lift' : 'Ramp', deck: lk.deck, floor: true });
    ways.forEach(function (w) { items.push(w); });
    var rooms = [glass].concat(L.rooms), doors = [arch].concat(L.doors);
    var inX = ld.axis === 'x' ? (ld.wall[0] >= lk.x1 - 1e-3 ? lk.x1 - 0.5 : lk.x0 + 0.5) : ld.xc, inZ = ld.axis === 'x' ? ld.zc : (ld.wall[0] >= lk.z1 - 1e-3 ? lk.z1 - 0.5 : lk.z0 + 0.5);
    var face = ld.axis === 'x' ? (ld.wall[0] >= lk.x1 - 1e-3 ? Math.PI / 2 : -Math.PI / 2) : (ld.wall[0] >= lk.z1 - 1e-3 ? 0 : Math.PI);
    var out = { kind: 'ship', custom: true, hullId: opts.hullId, palette: base.palette, tower: false, spawn: base.spawn, aboard: { x: inX, z: inZ, yaw: face },
                rooms: rooms, doors: doors, items: items, floorY: g.floorY, k: base.k, bay: base.bay, size: opts.size, raised: null,
                stations: [], bunks: got.bunks.length * 2, bunkAt: got.bunks, sides: [], turrets: [], beds: [], crates: [], drive: null, second: null,
                medkit: base.medkit && !base.medkit.dy ? base.medkit : null, ramp: rp, life: null, radio: null, science: null, fleet: got.fleet, cues: [], gates: [], hullWindows: [],
                boxes: got.boxes, panels: panels, lockPanel: ctl, decks: null };
    items.forEach(function (it) { if (it.kind === 'radio') out.radio = { room: null, console: it }; });
    /* No fleet room: the console in the cockpit's wall, as a small hull has. */
    if (!out.fleet && base.fleet && base.fleet.cockpit) out.fleet = base.fleet;
    else if (out.fleet) out.items = items = items.filter(function (it) { return !(it.kind === 'station' && it.cockpit); });
    if (L.decks.length > 1) {
      out.deckY = {}; out.deckName = {}; out.deckOrder = order; out.deckAll = order; out.carZ = null; out.decks = decks;
      L.decks.forEach(function (d) { out.deckY[d.key] = d.y; out.deckName[d.key] = d.name; });
      order.forEach(function (dk) {
        var v = {}; for (var q in out) v[q] = out[q];
        v.deck = dk; v.floorY = out.deckY[dk]; v.ship = out; v.decks = null; v.deckLabel = out.deckName[dk];
        ['rooms', 'doors', 'items', 'bunkAt'].forEach(function (f) { v[f] = out[f].filter(function (o) { return o.deck === dk; }); });
        decks[dk] = v;
      });
      panels.forEach(function (it) { it.arrive.plan = decks[it.to]; });
      /* The rest of the game asks for the deck her airlock is on by the
       * name `main`. Not one more deck to count: the same one. */
      if (!decks.main) {
        Object.defineProperty(decks, 'main', { value: decks[lk.deck], enumerable: false });
        Object.defineProperty(out.deckY, 'main', { value: out.deckY[lk.deck], enumerable: false });
      }
    }
    return out;
  }
  /* The airlock's control panel: on the inner door's own wall beside it, or
   * on the next wall if the door leaves no room there. */
  function lockPanel(lk, d, rp) {
    var X = d.axis === 'x', f = X ? (d.wall[0] >= lk.x1 - 1e-3 ? 'x1' : 'x0') : (d.wall[0] >= lk.z1 - 1e-3 ? 'z1' : 'z0');
    var c = X ? d.zc : d.xc, lo = X ? lk.z0 : lk.x0, hi = X ? lk.z1 : lk.x1, into = f.charAt(1) === '0' ? 1 : -1, spots = [];
    [c + d.hw + 0.35, c - d.hw - 0.35].forEach(function (u) { if (u > lo + 0.22 && u < hi - 0.22) spots.push({ side: f, u: u, x: X ? lk[f] + into * 0.35 : u, z: X ? u : lk[f] + into * 0.35 }); });
    [[hi, '1'], [lo, '0']].forEach(function (e) {
      var s = (X ? 'z' : 'x') + e[1], in2 = e[1] === '0' ? 1 : -1, u = lk[f] + into * 0.45;
      spots.push({ side: s, u: u, x: X ? u : e[0] + in2 * 0.35, z: X ? e[0] + in2 * 0.35 : u });
    });
    function over(s) { return s.x > rp.x0 - 0.1 && s.x < rp.x1 + 0.1 && s.z > rp.foot - 0.1 && s.z < rp.hinge + 0.1; }
    return spots.filter(function (s) { return !over(s); })[0] || spots[0];
  }

  /* ---- drawing the rooms ---------------------------------------------------
   * Called by shipdeck.js meshesIn, which has drawn the nose. `K` is its kit
   * of drawing helpers. */
  var LOOK = { desk: 'console', rack: 'locker', locker: 'locker', cabinet: 'jamb', counter: 'console', table: 'console', tank: 'rib', drive: 'bulk', core: 'bulk', bed: 'seat', bunk: 'rib', sofa: 'seat', crate: 'crate' };
  function roomMesh(K, m, pal, p) {
    var rp = p.ramp, lk = p.rooms.filter(function (r) { return r.id === 'airlock'; })[0];
    function fy(dk) { return p.deckY && p.deckY[dk] !== undefined ? p.deckY[dk] : p.floorY; }
    /* The airlock's floor, round its well, and the well's edge. */
    var y = fy(lk.deck), F = pal.passFloor, e = 0.07, k = 0.003, yy = y + 0.004;
    function flat(x0, z0, x1, z1, h, col) { if (x1 - x0 > 1e-4 && z1 - z0 > 1e-4) K.quad(m, [x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], col); }
    flat(lk.x0, rp.hinge, lk.x1, lk.z1, y, F); flat(lk.x0, lk.z0, lk.x1, rp.foot, y, F);
    flat(lk.x0, rp.foot, rp.x0, rp.hinge, y, F); flat(rp.x1, rp.foot, lk.x1, rp.hinge, y, F);
    flat(rp.x0 - e, rp.hinge + k, rp.x1 + e, rp.hinge + e, yy, pal.hazard); flat(rp.x0 - e, rp.foot - e, rp.x1 + e, rp.foot - k, yy, pal.hazard);
    flat(rp.x0 - e, rp.foot - k, rp.x0 - k, rp.hinge + k, yy, pal.hazard); flat(rp.x1 + k, rp.foot - k, rp.x1 + e, rp.hinge + k, yy, pal.hazard);
    /* Its panel, and the lamp over it. */
    var c = p.lockPanel, X = c.side.charAt(0) === 'x', into = c.side.charAt(1) === '0' ? 1 : -1, f = lk[c.side], n = X ? [into, 0, 0] : [0, 0, into];
    function onWall(mm, u0, v0, u1, v1, d, col) {
      function P(u, v) { return X ? [f + into * d, y + v, c.u + u] : [c.u + u, y + v, f + into * d]; }
      K.quad(mm, P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), col);
    }
    function slab(mm, u0, v0, u1, v1, d0, d1, col) {
      var a = f + into * d0, b = f + into * d1, lo = Math.min(a, b), hi = Math.max(a, b);
      if (X) K.box(mm, lo, y + v0, c.u + u0, hi, y + v1, c.u + u1, col); else K.box(mm, c.u + u0, y + v0, lo, c.u + u1, y + v1, hi, col);
    }
    slab(m, -0.2, 1.05, 0.2, 1.55, 0.003, 0.08, pal.jamb);
    onWall(m, -0.15, 1.12, 0.15, 1.48, 0.086, pal.trim);
    K.plate(m, X ? [f + into * 0.012, y + 1.625, c.u] : [c.u, y + 1.625, f + into * 0.012], n, 'AIRLOCK', 0.007);
    var lampOk = K.mesh(), lampNo = K.mesh();
    onWall(lampOk, -0.12, 1.72, 0.12, 1.82, 0.012, pal.hatchLit); onWall(lampNo, -0.12, 1.72, 0.12, 1.82, 0.012, pal.hatchShut);
    /* The lifts' and stairs' buttons: green up, red down, as the game's are. */
    (p.panels || []).forEach(function (it) {
      var r = p.rooms.filter(function (q) { return q.deck === it.deck && it.x > q.x0 && it.x < q.x1 && it.z > q.z0 && it.z < q.z1; })[0];
      if (!r) return;
      var wx = it.wall.charAt(0) === 'x', inn = it.wall.charAt(1) === '0' ? 1 : -1, w = r[it.wall], h = fy(it.deck), u = wx ? it.z : it.x;
      function P(a, v, d) { return wx ? [w + inn * d, h + v, u + a] : [u + a, h + v, w + inn * d]; }
      K.quad(m, P(-0.16, 1.1, 0.01), P(0.16, 1.1, 0.01), P(0.16, 1.5, 0.01), P(-0.16, 1.5, 0.01), pal.jamb);
      var a = it.up ? 1.2 : 1.4, b = it.up ? 1.4 : 1.2, s = Math.sign(b - a);
      K.tri(m, P(-0.1, a, 0.03), P(0.1, a, 0.03), P(0, b, 0.03), it.up ? '!#4dff7a' : '!#ff5a4a');
      K.quad(m, P(-0.1, a - s * 0.05, 0.03), P(0.1, a - s * 0.05, 0.03), P(0.1, a - s * 0.02, 0.03), P(-0.1, a - s * 0.02, 0.03), it.up ? '!#4dff7a' : '!#ff5a4a');
    });
    /* A ladder's hatch in the floor it comes up through. */
    p.items.forEach(function (it) {
      if (it.kind !== 'climb' || it.up) return;
      var h = fy(it.deck);
      K.box(m, it.x - 0.35, h + 0.002, it.z - 0.35, it.x + 0.35, h + 0.03, it.z + 0.35, pal.hazardDark, pal.jamb);
      K.box(m, it.x - 0.08, h + 0.03, it.z - 0.03, it.x + 0.08, h + 0.06, it.z + 0.03, pal.hazard);
    });
    p.boxes.forEach(function (b) { piece(K, m, pal, b, fy(b.deck)); });
    return { lampOk: lampOk, lampNo: lampNo };
  }
  function piece(K, m, pal, b, y) {
    var g = 0.004, x0 = b.x0 + g, x1 = b.x1 - g, z0 = b.z0 + g, z1 = b.z1 - g, col = pal[LOOK[b.look]] || pal.console, top = y + b.y1, f = y + g;
    var X = b.side.charAt(0) === 'x', into = b.side.charAt(1) === '0' ? 1 : -1;
    /* A strip on the face you look at: u 0..1 along it, v metres up. */
    function strip(u0, v0, u1, v1, c, d) {
      var w = (into > 0 ? (X ? x1 : z1) : (X ? x0 : z0)) + into * (d || 0.004);
      function P(u, v) { return X ? [w, y + v, z0 + (z1 - z0) * u] : [x0 + (x1 - x0) * u, y + v, w]; }
      K.quad(m, P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), c);
    }
    if (b.look === 'bunk') {
      K.box(m, x0, y + 0.28, z0, x1, y + 0.42, z1, pal.rib); K.box(m, x0 + 0.04, y + 0.42, z0 + 0.04, x1 - 0.04, y + 0.54, z1 - 0.04, pal.blanket);
      K.box(m, x0, y + 1.34, z0, x1, y + 1.46, z1, pal.rib); K.box(m, x0 + 0.04, y + 1.46, z0 + 0.04, x1 - 0.04, y + 1.58, z1 - 0.04, pal.blanket);
      [[x0, z0], [x1 - 0.05, z0], [x0, z1 - 0.05], [x1 - 0.05, z1 - 0.05]].forEach(function (q) { K.box(m, q[0], f, q[1], q[0] + 0.05, y + 1.34, q[1] + 0.05, pal.jamb); });
      return;
    }
    if (b.look === 'table') {
      K.box(m, x0, top - 0.05, z0, x1, top, z1, pal.console, pal.locker);
      [[x0 + 0.05, z0 + 0.05], [x1 - 0.11, z0 + 0.05], [x0 + 0.05, z1 - 0.11], [x1 - 0.11, z1 - 0.11]].forEach(function (q) { K.box(m, q[0], f, q[1], q[0] + 0.06, top - 0.05, q[1] + 0.06, pal.rib); });
      return;
    }
    K.box(m, x0, f, z0, x1, top, z1, b.look === 'crate' ? '#6a5638' : col, b.look === 'counter' ? pal.locker : b.look === 'crate' ? '#7b6542' : undefined);
    if (b.look === 'desk') {
      /* The desk, and its screen against the wall behind it. */
      var a = 0.12;
      if (X) K.box(m, into > 0 ? x0 : x1 - a, top, z0 + 0.06, into > 0 ? x0 + a : x1, top + 0.5, z1 - 0.06, pal.jamb);
      else K.box(m, x0 + 0.06, top, into > 0 ? z0 : z1 - a, x1 - 0.06, top + 0.5, into > 0 ? z0 + a : z1, pal.jamb);
      var w = (X ? (into > 0 ? x0 : x1) : (into > 0 ? z0 : z1)) + into * (a + 0.005), s0 = (X ? z0 : x0) + 0.12, s1 = (X ? z1 : x1) - 0.12;
      var P = function (u, v) { return X ? [w, v, u] : [u, v, w]; };
      K.quad(m, P(s0, top + 0.06), P(s1, top + 0.06), P(s1, top + 0.44), P(s0, top + 0.44), '#0a1a22');
      for (var i = 0; i < 4; i++) K.quad(m, off(P(s0 + 0.04, top + 0.12 + i * 0.08)), off(P(s0 + (s1 - s0) * (0.45 + 0.13 * ((i * 7) % 4)), top + 0.12 + i * 0.08)), off(P(s0 + (s1 - s0) * (0.45 + 0.13 * ((i * 7) % 4)), top + 0.15 + i * 0.08)), off(P(s0 + 0.04, top + 0.15 + i * 0.08)), pal.trim);
    } else if (b.look === 'rack') { for (var j = 0; j < 4; j++) strip(0.12, 0.3 + j * 0.32, 0.88, 0.36 + j * 0.32, j % 2 ? pal.trim : pal.rib); }
    else if (b.look === 'locker') { strip(0.49, 0.1, 0.51, b.y1 - 0.1, pal.jamb); strip(0.42, 1.0, 0.46, 1.2, pal.trim); }
    else if (b.look === 'cabinet') strip(0.08, b.y1 - 0.35, 0.92, b.y1 - 0.28, '!#7dffb0');
    else if (b.look === 'drive') { strip(0.05, 0.5, 0.95, 0.62, pal.hazard); strip(0.05, 1.15, 0.95, 1.22, '!#ff9a4a'); }
    else if (b.look === 'core') { strip(0.2, 0.7, 0.8, 1.6, '!#5fd0ff'); strip(0, 0.05, 1, 0.18, pal.hazard); }
    else if (b.look === 'tank') { strip(0.1, 0.4, 0.9, 0.46, pal.trim); strip(0.1, 1.2, 0.9, 1.26, pal.trim); }
    else if (b.look === 'bed') { strip(0.05, b.y1 - 0.1, 0.95, b.y1 - 0.05, '!#7dffb0'); }
    else if (b.look === 'crate') strip(0.3, b.y1 - 0.45, 0.7, b.y1 - 0.2, '#c9b48a');
    function off(q) { return X ? [q[0] + into * 0.004, q[1], q[2]] : [q[0], q[1], q[2] + into * 0.004]; }
  }

  /* ---- her outside ---------------------------------------------------------
   * Every room grown by the thickness of her plating, rounded out to a
   * CELL, and the lot joined into one skin: only faces with open space on
   * one side are kept, so no plate of one room stands inside the next. Any
   * slot between two rooms on a deck is filled across, so she is a hull and
   * not a stack of crates. Then the nose, her engines, her legs and the
   * places guns go. Returns { src, fit }: src as hulls.js has a model (unit
   * length, z forward), fit as hullfit.js has a hull. */
  var COL = { side: '#7d8794', top: '#8f99a5', belly: '#4a525c', band: '#c7722c', glass: '#16303f', frame: '#5b6570', engine: '#3a4149', glow: '!#7fd4ff', lamp: '!#ffe2a0', port: '!#ff4a3a', stbd: '!#4aff7a' };
  function skin(plan, g) {
    var L = lay(plan, g);
    if (!L || !L.lockDoor) return null;
    function out0(v) { return Math.floor(v / CELL + 1e-6) * CELL; }
    function out1(v) { return Math.ceil(v / CELL - 1e-6) * CELL; }
    var zf = g.bulkZ, bx = L.rooms.map(function (r) {
      var y = L.floor[r.deck];
      return { x0: out0(r.x0 - PLATE), x1: out1(r.x1 + PLATE), y0: out0(y - PLATE), y1: out1(y + r.y1 + PLATE), z0: out0(r.z0 - PLATE), z1: r.nose ? zf : Math.min(out1(r.z1 + PLATE), 1e9) };
    });
    /* The nose's collar, so its glass stands on something. */
    var side = Math.max(g.sideX, Math.abs(g.quarterOuter[0])) + 0.2, nb = g.floorY - 0.65, nt = g.ceilY + 0.3;
    bx.push({ x0: -side, x1: side, y0: nb, y1: nt, z0: zf - 0.6, z1: zf });
    var ax = { x: [], y: [], z: [] };
    bx.forEach(function (b) { ['x', 'y', 'z'].forEach(function (a) { [b[a + '0'], b[a + '1']].forEach(function (v) { if (!ax[a].some(function (q) { return Math.abs(q - v) < 1e-6; })) ax[a].push(v); }); }); });
    ['x', 'y', 'z'].forEach(function (a) { ax[a].sort(function (p, q) { return p - q; }); });
    var nx = ax.x.length - 1, ny = ax.y.length - 1, nz = ax.z.length - 1, full = new Uint8Array(nx * ny * nz);
    function id(i, j, k) { return i + nx * (j + ny * k); }
    bx.forEach(function (b) {
      for (var k = 0; k < nz; k++) { var zc = (ax.z[k] + ax.z[k + 1]) / 2; if (zc < b.z0 || zc > b.z1) continue;
        for (var j = 0; j < ny; j++) { var yc = (ax.y[j] + ax.y[j + 1]) / 2; if (yc < b.y0 || yc > b.y1) continue;
          for (var i = 0; i < nx; i++) { var xc = (ax.x[i] + ax.x[i + 1]) / 2; if (xc > b.x0 && xc < b.x1) full[id(i, j, k)] = 1; } } }
    });
    /* Nothing is filled in over the ramp's way down. */
    var rp = wayOut(L.lock, L.lockDoor, dropOf(L), 'S'), ly = L.floor[L.lock.deck];
    function inWell(i, j, k) { return rp && ax.y[j] < ly - PLATE - 1e-6 && ax.x[i + 1] > rp.x0 - 1 && ax.x[i] < rp.x1 + 1 && ax.z[k + 1] > rp.foot - 1 && ax.z[k] < rp.hinge + 1; }
    for (var k = 0; k < nz; k++) for (var j = 0; j < ny; j++) {
      var a = -1, b = -1;
      for (var i = 0; i < nx; i++) if (full[id(i, j, k)]) { if (a < 0) a = i; b = i; }
      for (i = a + 1; a >= 0 && i < b; i++) if (!inWell(i, j, k)) full[id(i, j, k)] = 1;
    }
    var m = { v: [], f: [], c: [] };
    function quad(p, q, r, s, col) { var n = m.v.length; m.v.push(p, q, r, s); m.f.push([n, n + 1, n + 2], [n, n + 2, n + 3]); m.c.push(col, col); }
    function solid(i, j, k) { return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && full[id(i, j, k)]; }
    var bandY = L.floor[L.cock.deck] + 1.1;
    /* One direction at a time: the open faces of each layer, joined into the
     * widest rectangles they make. */
    function sweep(A, U, V, nA, nU, nV, at, dir, col) {
      for (var s = 0; s < nA; s++) {
        var open = [], u, v;
        for (v = 0; v < nV; v++) for (u = 0; u < nU; u++) { var c = at(s, u, v); open.push(solid(c[0], c[1], c[2]) && !solid(c[0] + dir[0], c[1] + dir[1], c[2] + dir[2]) ? 1 : 0); }
        for (v = 0; v < nV; v++) for (u = 0; u < nU; u++) {
          if (!open[u + nU * v]) continue;
          var w = 1, h = 1;
          while (u + w < nU && open[u + w + nU * v]) w++;
          grow: while (v + h < nV) { for (var t = 0; t < w; t++) if (!open[u + t + nU * (v + h)]) break grow; h++; }
          for (var q = 0; q < h; q++) for (t = 0; t < w; t++) open[u + t + nU * (v + q)] = 0;
          var plane = dir[0] + dir[1] + dir[2] > 0 ? A[s + 1] : A[s];
          col(plane, U[u], U[u + w], V[v], V[v + h]);
        }
      }
    }
    function sides(x, z0, z1, y0, y1) {
      var P = function (z, y) { return [x, y, z]; }, s = x > 0;
      var b0 = Math.max(y0, bandY), b1 = Math.min(y1, bandY + 0.35), cuts = b1 - b0 > 0.05 ? [[y0, b0, COL.side], [b0, b1, COL.band], [b1, y1, COL.side]] : [[y0, y1, COL.side]];
      cuts.forEach(function (c) { if (c[1] - c[0] > 1e-4) { if (s) quad(P(z0, c[0]), P(z0, c[1]), P(z1, c[1]), P(z1, c[0]), c[2]); else quad(P(z0, c[0]), P(z1, c[0]), P(z1, c[1]), P(z0, c[1]), c[2]); } });
    }
    sweep(ax.x, ax.z, ax.y, nx, nz, ny, function (s, u, v) { return [s, v, u]; }, [1, 0, 0], sides);
    sweep(ax.x, ax.z, ax.y, nx, nz, ny, function (s, u, v) { return [s, v, u]; }, [-1, 0, 0], function (x, z0, z1, y0, y1) {
      [[y0, y1, COL.side]].forEach(function (c) {
        var b0 = Math.max(y0, bandY), b1 = Math.min(y1, bandY + 0.35), cuts = b1 - b0 > 0.05 ? [[y0, b0, COL.side], [b0, b1, COL.band], [b1, y1, COL.side]] : [c];
        cuts.forEach(function (e) { if (e[1] - e[0] > 1e-4) quad([x, e[0], z0], [x, e[0], z1], [x, e[1], z1], [x, e[1], z0], e[2]); });
      });
    });
    sweep(ax.y, ax.x, ax.z, ny, nx, nz, function (s, u, v) { return [u, s, v]; }, [0, 1, 0], function (y, x0, x1, z0, z1) { quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], COL.top); });
    sweep(ax.y, ax.x, ax.z, ny, nx, nz, function (s, u, v) { return [u, s, v]; }, [0, -1, 0], function (y, x0, x1, z0, z1) { quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], COL.belly); });
    sweep(ax.z, ax.x, ax.y, nz, nx, ny, function (s, u, v) { return [u, v, s]; }, [0, 0, 1], function (z, x0, x1, y0, y1) { quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], COL.side); });
    sweep(ax.z, ax.x, ax.y, nz, nx, ny, function (s, u, v) { return [u, v, s]; }, [0, 0, -1], function (z, x0, x1, y0, y1) { quad([x0, y0, z], [x0, y1, z], [x1, y1, z], [x1, y0, z], COL.belly); });

    function boxAt(x0, y0, z0, x1, y1, z1, col, to) {
      to = to || m;
      var n = to.v.length;
      to.v.push([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2]].forEach(function (f) { to.f.push([n + f[0], n + f[1], n + f[2]]); to.c.push(col); });
    }
    /* The nose: three rings, sill and brow, tapering to the front, glass
     * between the sill and the brow. */
    var zt = Math.max(g.footZ, g.frontZ) + 0.25, sill = g.floorY + 0.95, zm = g.meetZ, hwF = Math.max(0.85, g.hingeX + 0.25);
    var ring = [[side, nb, nt, zf], [side, nb + 0.05, nt, zm], [hwF, nb + 0.25, sill + 0.75, zt]];
    function R(i, s, lvl) { var q = ring[i], w = q[0], y = lvl === 0 ? q[1] : lvl === 1 ? Math.min(sill, q[2] - 0.2) : q[2], t = lvl === 2 && i < 2 ? w * 0.72 : lvl === 2 ? w * 0.7 : w; return [s * t, y, q[3]]; }
    function face(p, q, r, s2, col, flip) { if (flip) quad(p, s2, r, q, col); else quad(p, q, r, s2, col); }
    [1, -1].forEach(function (s) {
      for (var i = 0; i < 2; i++) for (var l = 0; l < 2; l++) face(R(i, s, l), R(i, s, l + 1), R(i + 1, s, l + 1), R(i + 1, s, l), l ? COL.glass : COL.side, s < 0);
    });
    for (i = 0; i < 2; i++) {
      quad(R(i, -1, 2), R(i + 1, -1, 2), R(i + 1, 1, 2), R(i, 1, 2), i ? COL.glass : COL.top);
      quad(R(i, -1, 0), R(i, 1, 0), R(i + 1, 1, 0), R(i + 1, -1, 0), COL.belly);
    }
    quad(R(2, -1, 0), R(2, 1, 0), R(2, 1, 1), R(2, -1, 1), COL.side); quad(R(2, -1, 1), R(2, 1, 1), R(2, 1, 2), R(2, -1, 2), COL.glass);
    /* Where the skin is over a point, looking down on it or up at it. */
    function skinY(x, z, up) {
      for (var n = 0; n < ny; n++) { var j = up ? ny - 1 - n : n, i = cellOf(ax.x, x), k = cellOf(ax.z, z); if (solid(i, j, k)) return up ? ax.y[j + 1] : ax.y[j]; }
      return null;
    }
    function cellOf(A, v) { for (var i = 0; i + 1 < A.length; i++) if (v >= A[i] && v < A[i + 1]) return i; return -1; }
    /* Engines across her stern, on the deck with the most of it. */
    var zs = ax.z[0], back = bx.filter(function (b) { return b.z0 < zs + 1.5; }).sort(function (a, b) { return (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0); })[0];
    var size = global.ShipPlans.sizeClass(plan).size, want = size === 'S' ? 2 : size === 'M' ? 2 : 3, eh = back.y1 - back.y0, ew = back.x1 - back.x0;
    var er = Math.max(0.35, Math.min(size === 'L' ? 1.15 : 0.9, eh * 0.36, ew / want * 0.42)), engines = [];
    for (i = 0; i < want; i++) {
      var ex = (back.x0 + back.x1) / 2 + (i - (want - 1) / 2) * ew / want, ey = (back.y0 + back.y1) / 2, N = 10, z1 = back.z0 + 0.05, z0 = back.z0 - er * 1.1;
      for (var q = 0; q < N; q++) {
        var t0 = q / N * Math.PI * 2, t1 = (q + 1) / N * Math.PI * 2;
        var P = function (t, r, z) { return [ex + Math.cos(t) * r, ey + Math.sin(t) * r, z]; };
        quad(P(t0, er, z1), P(t0, er * 0.86, z0), P(t1, er * 0.86, z0), P(t1, er, z1), COL.engine);
        quad(P(t0, er * 0.86, z0), P(t0, er * 0.6, z0 + 0.12), P(t1, er * 0.6, z0 + 0.12), P(t1, er * 0.86, z0), COL.frame);
        quad(P(t0, er * 0.6, z0 + 0.12), [ex, ey, z0 + 0.12], [ex, ey, z0 + 0.12], P(t1, er * 0.6, z0 + 0.12), COL.glow);
      }
      engines.push([ex, ey, z0, er * 0.6]);
    }
    /* A mast, and her lights: red to port, green to starboard. */
    var top = ax.y[ny], tb = bx.filter(function (b) { return Math.abs(b.y1 - top) < 1e-6; })[0], mx = (tb.x0 + tb.x1) / 2, mz = (tb.z0 + tb.z1) / 2;
    boxAt(mx - 0.05, top, mz - 0.05, mx + 0.05, top + 0.95, mz + 0.05, COL.frame); boxAt(mx - 0.3, top + 0.7, mz - 0.03, mx + 0.3, top + 0.76, mz + 0.03, COL.frame);
    var wl = bx.reduce(function (a, b) { return !a || b.x0 < a.x0 ? b : a; }, null), wr = bx.reduce(function (a, b) { return !a || b.x1 > a.x1 ? b : a; }, null);
    boxAt(wl.x0 - 0.06, (wl.y0 + wl.y1) / 2, wl.z1 - 0.7, wl.x0 + 0.02, (wl.y0 + wl.y1) / 2 + 0.14, wl.z1 - 0.4, COL.port);
    boxAt(wr.x1 - 0.02, (wr.y0 + wr.y1) / 2, wr.z1 - 0.7, wr.x1 + 0.06, (wr.y0 + wr.y1) / 2 + 0.14, wr.z1 - 0.4, COL.stbd);
    /* Her legs: under her lowest deck's corners, clear of the way out, each
     * folding aft into a housing on her belly. */
    var ground = Math.min.apply(null, L.decks.map(function (d) { return d.y; })) - PLATE - LEG, low = ax.y[0], legs = [], zA = zs + 0.6, zB = zf - 0.2, HS = 0.32;
    var under = bx.filter(function (b) { return b.y0 < low + 0.75; }), ux0 = 1e9, ux1 = -1e9, uz0 = 1e9, uz1 = -1e9;
    under.forEach(function (b) { ux0 = Math.min(ux0, b.x0); ux1 = Math.max(ux1, b.x1); uz0 = Math.min(uz0, b.z0); uz1 = Math.max(uz1, b.z1); });
    function clearLeg(x, z) { return !rp || x < rp.x0 - 1.0 || x > rp.x1 + 1.0 || z < (rp.mode === 'lift' ? rp.foot : rp.hinge - rp.run) - 1.6 || z - 2 > rp.hinge + 0.6; }
    function seek(sx, sz) {
      var x, z;
      var best = null, bd = 1e9;
      for (x = ux0 + 0.4; x <= ux1 - 0.4 + 1e-6; x += 0.2) for (z = uz0 + 2.3; z <= uz1 - 0.3 + 1e-6; z += 0.2) {
        /* The skin all over the ground the folded leg will lie under. */
        var b0 = 1e9, b1 = -1e9, gap = !clearLeg(x, z);
        for (var i = -1; i <= 1 && !gap; i++) for (var j = 0; j < 8; j++) { var ys = skinY(x + i * (HS + 0.01), z + 0.26 - j * 0.332, false); if (ys === null) { gap = true; break; } b0 = Math.min(b0, ys); b1 = Math.max(b1, ys); }
        if (gap || b1 - b0 > 0.6) continue;
        if (legs.some(function (l) { return Math.abs(l.x - x) < 0.9 && Math.abs(l.z - z) < 2.4; })) continue;
        var d = Math.abs(x - (sx > 0 ? ux1 - 0.4 : ux0 + 0.4)) + Math.abs(z - (sz > 0 ? uz1 - 0.3 : uz0 + 2.3)) * 0.7 + (Math.max(b0, b1) - low) * 0.5;
        if (d < bd) { bd = d; best = { x: x, z: z, y: Math.min(b0, b1), y1: Math.max(b0, b1) }; }
      }
      if (best) legs.push(best);
    }
    [[1, -1], [-1, -1], [1, 1], [-1, 1]].forEach(function (s) { seek(s[0], s[1]); });
    var gear = legs.map(function (l, n) {
      var h = l.y - 0.02 - ground, foot = { v: [], f: [], c: [] };
      boxAt(l.x - HS, l.y - 0.3, l.z - 2.05, l.x + HS, l.y1 + 0.05, l.z + 0.25, COL.belly);
      boxAt(-0.09, -h + 0.1, -0.09, 0.09, 0, 0.09, COL.frame, foot); boxAt(-0.24, -h, -0.2, 0.24, -h + 0.1, 0.2, COL.engine, foot);
      return { id: 'leg' + n, role: 'strut', pivot: [l.x, l.y - 0.02, l.z], axis: [1, 0, 0], stow: Math.PI / 2, mesh: foot };
    });
    /* Where guns go, one place for each she can carry: along the top of
     * her, forward, clear of the mast. */
    var mounts = [], many = Math.max(1, global.CustomHull.figures(plan).slots.hardpoint);
    for (var zg = zf - 0.7; zg > zs + 1.5 && mounts.length < many; zg -= 1.6) {
      for (var xs = Math.min(1.5, side - 0.5); xs >= 0.35; xs -= 0.35) {
        var yl = skinY(-xs, zg, true), yr = skinY(xs, zg, true);
        if (yl === null || yr === null || (Math.abs(mx) < xs + 0.5 && Math.abs(mz - zg) < 1)) continue;
        [[-xs, yl], [xs, yr]].forEach(function (q) { if (mounts.length < many) mounts.push({ at: [q[0], q[1], zg], to: [0, -1], len: 2.2, mz: [q[0], q[1] + 0.35, zg + 1.3] }); });
        break;
      }
    }
    if (!mounts.length) mounts.push({ at: [0, nt, zf - 0.3], to: [0, -1], len: 2.2, mz: [0, nt + 0.35, zf + 1] });

    /* Into the model's own frame: her middle at the origin, her length one. */
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    m.v.forEach(function (v) { for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a]); } });
    var len = hi[2] - lo[2], mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    function U(v) { return [(v[0] - mid[0]) / len, (v[1] - mid[1]) / len, (v[2] - mid[2]) / len]; }
    function pack(q) { var pal = []; return { ci: q.c.map(function (c) { var i = pal.indexOf(c); if (i < 0) { i = pal.length; pal.push(c); } return i; }), pal: pal }; }
    var P0 = pack(m), src = { v: m.v.map(U), f: m.f, pal: P0.pal, ci: P0.ci, span: [(hi[0] - lo[0]) / len, (hi[1] - lo[1]) / len, 1],
      engines: engines.map(function (e) { var u = U(e); return [u[0], u[1], u[2], e[3] / len]; }),
      mounts: mounts.map(function (q) { return { at: U(q.at), to: q.to, len: q.len / len, mz: U(q.mz) }; }),
      muzzles: mounts.map(function (q) { return U(q.mz); }),
      gear: gear.map(function (q) { var k2 = pack(q.mesh); return { id: q.id, role: q.role, pivot: U(q.pivot), axis: q.axis, stow: q.stow, v: q.mesh.v.map(function (v) { return [v[0] / len, v[1] / len, v[2] / len]; }), f: q.mesh.f, pal: k2.pal, ci: k2.ci }; }) };
    var drop = ly - ground;
    return { src: src, fit: { len: len, at: [-mid[0], -mid[1], -mid[2]], ground: ground - mid[1], drop: drop, dropRoom: Math.ceil(drop * 4) / 4, mode: rp ? rp.mode : 'lift', rampLen: rp ? rp.len : 2.6 }, legs: legs.length };
  }

  var CustomDeck = { noseBox: noseBox, lay: lay, starved: starved, wayOut: wayOut, deckPlan: deckPlan, roomMesh: roomMesh, skin: skin, headroom: headroom, dropOf: dropOf, LOW: LOW, NOSE_HW: NOSE_HW };
  global.CustomDeck = CustomDeck;
  if (typeof module !== 'undefined' && module.exports) module.exports = CustomDeck;
})(typeof window !== 'undefined' ? window : globalThis);
