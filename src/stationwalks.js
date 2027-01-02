/* stationwalks.js - the walk from a berth to the concourse, by the kind of
 * station it is (2027-01-02).
 *
 * Until now every station had one deck: a straight corridor, the cargo hall
 * at the end of it, the concourse past that. Astra's playtest found the walk
 * outside the ship the same everywhere, though the stations themselves are
 * built quite differently, and approved a plan for each kind:
 *
 *   spine    one long straight corridor, the concourse and the cargo hall on
 *            either side of it half way along
 *   ring     a loop you can walk right round, the concourse and the cargo
 *            hall in the middle of it
 *   cradle   four arms that meet at the concourse
 *   refinery two rows of berths that face each other across a big cargo
 *            hall, the concourse at one end of it, the bar and the crew hall
 *            at the other
 *   yard     a long gallery with every bay down one side of it, and windows
 *            and the rooms down the other
 *   fab, skimmer
 *            a horseshoe: the concourse in the bend, two legs of berths with
 *            windows on the court between them
 *   ground   a straight corridor with its bays staggered, the cargo hall and
 *            the concourse at the end the road comes to
 *
 * and asked that the walk be made more of: a berth is reached on foot, and
 * there are places along the way. So a berth's door opens on a flight of
 * stairs (STAIR below) and not on a lift's car, and along the corridors, in
 * the strip the stairs leave between them and the bays, there are rooms off
 * them (PLACES). The lift panels are still there for whoever wants the
 * quick way.
 *
 * WHAT HOLDS A PLAN TOGETHER. The walker's collision is axis-aligned boxes,
 * and a bay's door is on one of its x walls (walk.js placeBay), so bays hang
 * on corridors that run along z, or on the end wall of one that runs along
 * x. Nothing crosses: two corridors that meet are two rooms and a doorway.
 * A bay is as big as the station's own (about 68 m of corridor), and a berth
 * keeps its number whichever corridor it is on.
 *
 * Pure: geometry only, no draws. walk.js layout calls `build` with its own
 * room and door makers and puts the desks, boards, panels and ships in. */
(function (global) {
  'use strict';
  var W = 4.4, H = 4.8;          // m: a corridor; H is the height a berth's four-line sign needs (walk.js BAY_SPINE_H)
  var GAP = 1;                   // m between two bays

  /* THE STAIRS. The station's deck is under its berths: the lock on a berth's
   * stand is the head of a stair down to it. In the plan they are a room
   * between the corridor and the bay, STAIR.len along x; its floor is at the
   * deck's level at the corridor and STAIR.rise over it at the berth's door.
   * The flight is steep and short because it has to be under the lock, which
   * is 4 m deep (walk.js SPINE_W): past the lock's back wall there is only
   * the stand's own plate over you. */
  var STAIR = { len: 9, rise: 2.8, top: 0.8, run: 3.4, half: 1.6, headTop: 2.85, headFoot: 2.7, headRun: 4.8 };
  /* Height over the deck, `t` metres in from the berth's door. */
  function stairFloor(t) { return STAIR.rise * Math.max(0, Math.min(1, 1 - (t - STAIR.top) / STAIR.run)); }
  function stairHead(t) { return STAIR.headFoot + (STAIR.rise + STAIR.headTop - STAIR.headFoot) * Math.max(0, 1 - t / STAIR.headRun); }

  /* Places along the corridors, in the order a station of each kind has
   * them. */
  var PLACES = {
    spine: ['lounge', 'noodles', 'lockers', 'workshop', 'pods', 'garden'],
    ring: ['garden', 'lounge', 'noodles', 'lounge', 'pods', 'garden'],
    cradle: ['workshop', 'lockers', 'lounge', 'noodles', 'workshop', 'pods'],
    refinery: ['lockers', 'noodles', 'workshop', 'pods', 'lounge', 'lockers'],
    yard: ['workshop', 'noodles', 'lockers', 'lounge', 'workshop', 'pods'],
    fab: ['garden', 'lounge', 'noodles', 'pods', 'lounge'],
    skimmer: ['lounge', 'lockers', 'noodles', 'workshop', 'pods'],
    ground: ['garden', 'noodles', 'lockers', 'garden', 'workshop', 'pods']
  };
  var PLACE_NAME = { lounge: 'Viewing lounge', noodles: 'Noodle counter', lockers: 'Lockers', workshop: 'Workshop', pods: 'Sleeping pods', garden: 'Garden' };
  var PLACE_L = 11, PLACE_D = 7.6, PLACE_H = 3.8;

  /* The kind of station a model is: what main.js hands walk.js as `shape`.
   * Null is the one deck there was, which the rest still have. */
  function shapeOf(model) {
    var m = /^(spine|ring|cradle|refinery|yard|fab|skimmer|pad|runway|mountain)-/.exec(model || '');
    return m ? /^(pad|runway|mountain)$/.test(m[1]) ? 'ground' : m[1] : null;
  }

  /* `c`: { shape, bays, dims(i) -> { w, d, h }, room(...), door(...),
   * berth(i, x0, side, zc, dim) -> the bay's room, hung and its door cut by
   * walk.js }. Returns the rooms the rest of the deck is built round. */
  function build(c) {
    var out = { walks: [], back: null }, n = c.bays.length, nPlace = 0;
    var berths = [];

    function hall(id, x0, x1, z0, z1, label, h) {
      var r = c.room(id, 'corridor', x0, x1, z0, z1, h || H, label);
      r.walk = c.shape;
      out.walks.push(r);
      return r;
    }
    /* Bay `i` on `cor`'s wall at x = `wall`, its middle at z = `zc`. With air in it
     * and no covered walkway of its own, at the head of a stair. */
    function hang(i, cor, wall, side, zc, end) {
      var b = c.bays[i], dim = c.dims(i), foot = b.link === 'lift' && !b.airless;
      var x = wall + side * (foot ? STAIR.len : 0);
      /* `end`: on the end wall of a corridor along x, which is as wide as
       * the corridor is: it is the door that is put at zc, and not the bay. */
      if (end) { var y = c.doorOf(i, side, dim); zc -= y; }
      var br = c.berth(i, side < 0 ? x - dim.w : x, side, zc, dim), dz = (br.at0 + br.at1) / 2;
      berths[i] = br;
      if (foot) {
        var st = c.room('stair' + i, 'stair', Math.min(wall, x), Math.max(wall, x), dz - STAIR.half, dz + STAIR.half, STAIR.rise + STAIR.headTop, 'Stairs  \u00B7  berth ' + (i + 1));
        st.berth = i; st.side = side;
        br.level = STAIR.rise; br.stair = st; br.walkW = cor.x1 - cor.x0; br.walkH = cor.y1;
        br.hall = c.door(cor, st, 'x', wall, dz, 2 * STAIR.half - 0.1, 2.6);
        c.berthDoor(br, st, dz);
        place(cor, wall, side, br.z0, dz - STAIR.half, br.z1, dz + STAIR.half);
      } else c.berthDoor(br, cor, dz);
      return br;
    }
    /* A place off the corridor, beside a stair, on whichever side of it there
     * is the more wall. */
    function place(cor, wall, side, a0, a1, b1, b0) {
      var south = a1 - a0 >= b1 - b0, lo = Math.max(south ? a0 : b0, cor.z0), hi = Math.min(south ? a1 : b1, cor.z1);
      if (hi - lo < PLACE_L + 4) return;
      var what = PLACES[c.shape][nPlace % PLACES[c.shape].length], mid = (lo + hi) / 2;
      var r = c.room('place' + nPlace, 'place', side < 0 ? wall - PLACE_D : wall, side < 0 ? wall : wall + PLACE_D, mid - PLACE_L / 2, mid + PLACE_L / 2, PLACE_H, PLACE_NAME[what]);
      r.what = what; r.open = side < 0 ? 'x1' : 'x0'; nPlace++;
      c.door(cor, r, 'x', wall, mid, PLACE_L - 2.4, 3.0);
    }
    /* The same off a corridor that runs along x, its middle at `x`. */
    function placeX(cor, side, x) {
      var what = PLACES[c.shape][nPlace % PLACES[c.shape].length], wall = side < 0 ? cor.z0 : cor.z1;
      var r = c.room('place' + nPlace, 'place', x - PLACE_L / 2, x + PLACE_L / 2, side < 0 ? wall - PLACE_D : wall, side < 0 ? wall : wall + PLACE_D, PLACE_H, PLACE_NAME[what]);
      r.what = what; r.open = side < 0 ? 'z1' : 'z0'; nPlace++;
      c.door(cor, r, 'z', wall, x, PLACE_L - 2.4, 3.0);
    }
    /* And off one that runs along z, its middle at `z`. */
    function placeZ(cor, side, z) {
      var what = PLACES[c.shape][nPlace % PLACES[c.shape].length], wall = side < 0 ? cor.x0 : cor.x1;
      var r = c.room('place' + nPlace, 'place', side < 0 ? wall - PLACE_D : wall, side < 0 ? wall : wall + PLACE_D, z - PLACE_L / 2, z + PLACE_L / 2, PLACE_H, PLACE_NAME[what]);
      r.what = what; r.open = side < 0 ? 'x1' : 'x0'; nPlace++;
      c.door(cor, r, 'x', wall, z, PLACE_L - 2.4, 3.0);
    }
    /* Bays in a row along a corridor, from z = `z` going `dir`. Gives where
     * the last ends. */
    function row(list, cor, wall, side, z, dir) {
      list.forEach(function (i) {
        var d = c.dims(i).d;
        hang(i, cor, wall, side, z + dir * d / 2);
        z += dir * (d + GAP);
      });
      return z;
    }
    /* Which bay goes where, the shortest walk first: each row is where it
     * starts and which way it runs, and every bay, those with air in them
     * before those without, goes on whichever row puts its middle nearest to
     * `from`. Gives the rows their `list` and their `end`. */
    function spread(rows, from) {
      rows.forEach(function (r) { r.list = []; r.end = r.z; });
      air.concat(vac).forEach(function (i) {
        var d = c.dims(i).d, best = null, bd = 0;
        rows.forEach(function (r) { var far = Math.abs(r.end + r.dir * d / 2 - from); if (!best || far < bd - 1e-6) { best = r; bd = far; } });
        best.list.push(i); best.end += best.dir * (d + GAP);
      });
    }
    function low(rows, z) { return Math.min.apply(null, [z].concat(rows.map(function (r) { return r.end; }))) - 1; }
    function high(rows, z) { return Math.max.apply(null, [z].concat(rows.map(function (r) { return r.end; }))) + 1; }
    function fill(r, cor) { row(r.list, cor, r.side < 0 ? cor.x0 : cor.x1, r.side, r.z, r.dir); }
    function span(list) { return list.reduce(function (s, i) { return s + c.dims(i).d + GAP; }, 0); }
    /* The berths with no air in them, then the rest: where a plan has a place
     * for the big one it goes there. */
    var vac = [], air = [];
    c.bays.forEach(function (b, i) { (b.airless ? vac : air).push(i); });
    function deal(list, k) { var o = []; for (var j = 0; j < k; j++) o.push([]); list.forEach(function (i, m) { o[m % k].push(i); }); return o; }

    var lob = c.lobbyLen;

    if (c.shape === 'spine') {
      /* The corridor is x -W/2..W/2; z = 0 is the middle of the concourse. */
      var w = W / 2, half = Math.ceil(air.length / 2) - (air.length % 2);
      var so = deal(air.slice(0, half), 2), no = deal(air.slice(half), 2);
      /* The big berths at the south end, past the others, as the station has
       * them. */
      var sw = so[0].concat(vac.filter(function (_, k) { return k % 2 === 0; })), se = so[1].concat(vac.filter(function (_, k) { return k % 2; }));
      var s0 = Math.max(span(sw) + 24, span(se) + 21), n1 = Math.max(span(no[0]) + 12, span(no[1]) + 36);
      var cor = out.main = hall('spine', -w, w, -s0 - 1, n1 + 1, 'The long walk');
      out.conc = c.room('concourse', 'concourse', -w - 26, -w, -10, 10, 6, 'Concourse');
      c.door(cor, out.conc, 'x', -w, 0, 4.4, 3.2);
      out.cargo = c.room('cargo', 'cargohall', w, w + 24, -9, 9, 9, 'Cargo hall');
      c.door(cor, out.cargo, 'x', w, 0, 4.4, 3.2);
      out.bar = c.room('bar', 'bar', -w - 38, -w - 26, -6, 6, 3.6, 'The bar');
      c.door(out.conc, out.bar, 'x', -w - 26, 0, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', w + 7, w + 17, -19, -9, 3.4, 'Crew hall');
      c.door(out.cargo, out.hall, 'z', -9, w + 12, 2.0, 2.4);
      out.lobby = c.room('lifts', 'liftlobby', -w - 6, -w, -12 - lob, -12, 3.6, 'Berth lifts');
      c.door(out.lobby, cor, 'x', -w, -12 - lob / 2, 2.6, 2.6);
      out.back = { ox: w + 12, X: w + 24, S: -9, H: 16, out: cor };
      row(sw, cor, -w, -1, Math.min(-24, -13 - lob), -1); row(se, cor, w, 1, -21, -1);
      row(no[0], cor, -w, -1, 12, 1); row(no[1], cor, w, 1, 36, 1);
    } else if (c.shape === 'ring') {
      /* The concourse block is today's, cargo hall under it, x -13..13 and
       * z 0..38, its back rooms out to x 39 and z 57; the loop goes round
       * the lot. An odd berth is on a tail off the bottom of it. */
      var C = 28, tail = n % 2 ? air[1 % air.length] : -1;
      var rest = air.concat(vac).filter(function (i) { return i !== tail; }), two = deal(rest, 2);
      var hz = Math.max(46, span(two[0]) / 2 + 1, span(two[1]) / 2 + 1), lx = -34, rx = 44;
      var west = out.main = hall('spine', lx, lx + W, C - hz, C + hz, 'The ring  \u00B7  west');
      var east = hall('walk-e', rx, rx + W, C - hz, C + hz, 'The ring  \u00B7  east');
      var south = hall('walk-s', lx + W, rx, C - hz, C - hz + W, 'The ring  \u00B7  south');
      var north = hall('walk-n', lx + W, rx, C + hz - W, C + hz, 'The ring  \u00B7  north');
      [[west, lx + W], [east, rx]].forEach(function (q) {
        c.door(q[0], south, 'x', q[1], C - hz + W / 2, W - 0.4, 3.4);
        c.door(q[0], north, 'x', q[1], C + hz - W / 2, W - 0.4, 3.4);
      });
      out.cargo = c.room('cargo', 'cargohall', -12, 12, 0, 18, 9, 'Cargo hall');
      out.conc = c.room('concourse', 'concourse', -13, 13, 18, 38, 6, 'Concourse');
      c.door(out.cargo, out.conc, 'z', 18, 0, 4.4, 3.2);
      out.bar = c.room('bar', 'bar', -25, -13, 22, 34, 3.6, 'The bar');
      c.door(out.conc, out.bar, 'x', -13, 28, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', 13, 23, 21, 31, 3.4, 'Crew hall');
      c.door(out.conc, out.hall, 'x', 13, 26, 2.0, 2.4);
      out.lobby = c.room('lifts', 'liftlobby', -18, -12, 9 - lob / 2, 9 + lob / 2, 3.6, 'Berth lifts');
      c.door(out.lobby, out.cargo, 'x', -12, 9, 2.6, 2.6);
      var sp = hall('spoke-s', -W / 2, W / 2, C - hz + W, 0, 'Spoke');
      c.door(south, sp, 'z', C - hz + W, 0, W - 0.4, 3.4);
      c.door(sp, out.cargo, 'z', 0, 0, W - 0.4, 3.0);
      /* North and west of the concourse, clear of its counters and its bar. */
      var nw = hall('spoke-n', -12.9, -10.1, 38, C + hz - W, 'Spoke');
      c.door(out.conc, nw, 'z', 38, -11.5, 2.2, 2.6);
      c.door(nw, north, 'z', C + hz - W, -11.5, 2.4, 3.0);
      var ww = hall('spoke-w', lx + W, -13, 18.6, 21.4, 'Spoke');
      c.door(ww, out.conc, 'x', -13, 20, 2.2, 2.6);
      c.door(west, ww, 'x', lx + W, 20, 2.4, 3.0);
      out.back = { ox: 0, X: 12, S: 0, H: 38, out: out.conc };
      row(two[0], west, lx, -1, C - span(two[0]) / 2, 1);
      row(two[1], east, rx + W, 1, C - span(two[1]) / 2, 1);
      if (tail >= 0) {
        var td = c.dims(tail).d, low = C - hz;
        var tl = hall('walk-t', -W / 2, W / 2, low - td - 2, low, 'The south gate');
        c.door(south, tl, 'z', low, 0, W - 0.4, 3.4);
        /* Under the loop's own bays, which reach as low as it does. */
        hang(tail, tl, -W / 2, -1, low - 1 - td / 2);
      }
    } else if (c.shape === 'cradle') {
      /* The concourse is x -13..13, z 0..20, an arm off each side of it. */
      var v = W / 2, wEnd = air[0], eEnd = air[air.length > 1 ? 1 : 0], rem = c.bays.map(function (_, i) { return i; }).filter(function (i) { return i !== wEnd && i !== eEnd; });
      /* Round the arms: north and south by turns, each side of each. */
      var four = deal(rem, 4), nw4 = four[0], se4 = four[1], ne4 = four[2], sw4 = four[3];
      var A = 2.8;
      /* How far the bay on an arm's end comes north and south of the arm. */
      function reach(i, side) { var d = c.dims(i), y = c.doorOf(i, side, d); return { n: A - y + d.d / 2 + 2, s: A - y - d.d / 2 - 2 }; }
      function wide(lists) { return Math.max.apply(null, [0].concat(lists.map(function (l) { return Math.max.apply(null, [0].concat(l.map(function (i) { return c.dims(i).w + (c.bays[i].link === 'lift' ? STAIR.len : 0); }))); }))); }
      var rw = reach(wEnd, -1), re = reach(eEnd, 1);
      /* Short arms east and west with the other bays clear of the ends of
       * them, or arms as long as a bay is deep and the others close in to
       * the hub: whichever is the less to walk to the furthest door. */
      function ends(far) {
        var q = far ? { nn: 22, ne: 22, ss: -23, sse: -48, wx: -(v + wide([nw4, sw4]) + 2), ex: v + wide([ne4, se4]) + 2 }
                    : { nn: Math.max(22, rw.n), ne: Math.max(22, re.n), ss: Math.min(-23, rw.s), sse: Math.min(-48, re.s), wx: -30, ex: 58 };
        q.nEnd = Math.max(q.nn + span(nw4), q.ne + span(ne4)) + 1; q.sEnd = Math.min(q.ss - span(sw4), q.sse - span(se4)) - 1;
        q.worst = Math.max(q.nEnd, -q.sEnd, -q.wx, q.ex);
        return q;
      }
      var near = ends(false), long = ends(true), e = long.worst < near.worst ? long : near;
      var nn = e.nn, ne = e.ne, ss = e.ss, sse = e.sse, nEnd = e.nEnd, sEnd = e.sEnd, armE = e.ex, armW = e.wx;
      var sArm = out.main = hall('spine', -v, v, sEnd, 0, 'South arm');
      var nArm = hall('arm-n', -v, v, 20, nEnd, 'North arm');
      out.conc = c.room('concourse', 'concourse', -13, 13, 0, 20, 6, 'Concourse');
      c.door(sArm, out.conc, 'z', 0, 0, W - 0.4, 3.2);
      c.door(out.conc, nArm, 'z', 20, 0, 3.4, 3.2);
      var wArm = hall('arm-w', armW, -13, A - v, A + v, 'West arm'), eArm = hall('arm-e', 13, armE, A - v, A + v, 'East arm');
      c.door(wArm, out.conc, 'x', -13, A, 2.8, 3.0);
      c.door(out.conc, eArm, 'x', 13, A, 2.8, 3.0);
      out.bar = c.room('bar', 'bar', -25, -13, 7, 19, 3.6, 'The bar');
      c.door(out.conc, out.bar, 'x', -13, 13, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', 13, 23, 7, 17, 3.4, 'Crew hall');
      c.door(out.conc, out.hall, 'x', 13, 12, 2.0, 2.4);
      out.cargo = c.room('cargo', 'cargohall', v, v + 24, -45, -27, 9, 'Cargo hall');
      c.door(sArm, out.cargo, 'x', v, -36, 4.4, 3.2);
      out.lobby = c.room('lifts', 'liftlobby', -v - 6, -v, -6 - lob, -6, 3.6, 'Berth lifts');
      c.door(out.lobby, sArm, 'x', -v, -6 - lob / 2, 2.6, 2.6);
      out.back = { ox: v + 12, X: v + 24, S: -45, H: -20, out: sArm };
      hang(wEnd, wArm, armW, -1, A, true);
      placeX(wArm, -1, -21.5); placeX(eArm, 1, 34);
      if (armW < -60) { placeX(wArm, 1, -40); placeX(wArm, -1, (armW - 21.5) / 2); placeX(eArm, 1, 58); }
      if (eEnd !== wEnd) hang(eEnd, eArm, armE, 1, A, true);
      row(nw4, nArm, -v, -1, nn, 1); row(ne4, nArm, v, 1, ne, 1);
      row(sw4, sArm, -v, -1, ss, -1); row(se4, sArm, v, 1, sse, -1);
    } else if (c.shape === 'refinery') {
      /* The hall is x -13..13, z -30..28, with a wide way down each side of
       * it; the concourse is off its south end, z -50..-30, between the two.
       * The back rooms are behind its north-east corner, so the east way
       * starts below them. */
      var q = 13, rw6 = 6, RH = 6;
      var rr = [{ side: -1, z: -37, dir: 1 }, { side: -1, z: -40 - lob, dir: -1 }, { side: 1, z: -3, dir: -1 }];
      spread(rr, -40);
      var wv = out.main = hall('spine', -q - rw6, -q, low([rr[1]], -54 - lob), high([rr[0]], 29), 'West way', RH);
      var ev = hall('walk-e', q, q + rw6, low([rr[2]], -52), -2, 'East way', RH);
      out.cargo = c.room('cargo', 'cargohall', -q, q, -30, 28.8, 9, 'Cargo hall');
      out.conc = c.room('concourse', 'concourse', -q, q, -50, -30, 6, 'Concourse');
      c.door(out.conc, out.cargo, 'z', -30, -11.5, 2.2, 2.8);
      c.door(wv, out.conc, 'x', -q, -48, 2.6, 2.8); c.door(out.conc, ev, 'x', q, -48, 2.6, 2.8);
      c.door(wv, out.cargo, 'x', -q, -8, 4.4, 3.4); c.door(wv, out.cargo, 'x', -q, 20, 4.4, 3.4);
      c.door(out.cargo, ev, 'x', q, -12, 4.4, 3.4);
      /* The bar and the crew hall, off the far end. */
      var nk = hall('nook', -1, 1.8, 28.8, 46, 'The far end');
      c.door(out.cargo, nk, 'z', 28.8, 0.4, 2.4, 3.0);
      out.bar = c.room('bar', 'bar', -q, -1, 31, 43, 3.6, 'The bar');
      c.door(out.bar, nk, 'x', -1, 37, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', -6, 4, 46, 56, 3.4, 'Crew hall');
      c.door(nk, out.hall, 'z', 46, 0.4, 2.0, 2.4);
      out.lobby = c.room('lifts', 'liftlobby', -q - rw6 - 6, -q - rw6, -38.5 - lob, -38.5, 3.6, 'Berth lifts');
      c.door(out.lobby, wv, 'x', -q - rw6, -38.5 - lob / 2, 2.6, 2.6);
      out.back = { ox: q - 8, X: q, S: 0, H: 26, out: out.cargo };
      fill(rr[0], wv); fill(rr[1], wv); fill(rr[2], ev);
    } else if (c.shape === 'yard') {
      /* The gallery is x -6..0, the bays all on its west wall; z = 0 is the
       * middle of the concourse. */
      var gl = lob / 2 + 1.5, yr = [{ side: -1, z: gl, dir: 1 }, { side: -1, z: -gl, dir: -1 }];
      spread(yr, 0);
      var gal = out.main = hall('spine', -6, 0, low(yr, -14), high(yr, 44), 'The gallery', 5.6);
      out.conc = c.room('concourse', 'concourse', 12, 38, -10, 10, 6, 'Concourse');
      var into = hall('spoke', 0, 12, -9.4, -5.4, 'To the concourse');
      c.door(gal, into, 'x', 0, -7.4, 3.6, 3.4);
      c.door(into, out.conc, 'x', 12, -7.4, 3.2, 3.2);
      out.bar = c.room('bar', 'bar', 0.0, 12, -2, 10, 3.6, 'The bar');
      c.door(out.bar, out.conc, 'x', 12, 4, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', 38, 48, -7, 3, 3.4, 'Crew hall');
      c.door(out.conc, out.hall, 'x', 38, -2, 2.0, 2.4);
      out.cargo = c.room('cargo', 'cargohall', 0, 24, 12, 30, 9, 'Cargo hall');
      c.door(gal, out.cargo, 'x', 0, 21, 4.4, 3.6);
      out.lobby = c.room('lifts', 'liftlobby', -12, -6, -lob / 2, lob / 2, 3.6, 'Berth lifts');
      c.door(out.lobby, gal, 'x', -6, 0, 2.6, 2.6);
      out.back = { ox: 12, X: 24, S: 12, H: 38, out: gal };
      fill(yr[0], gal); fill(yr[1], gal);
      /* Off the far wall too, where there is no bay to walk to. */
      placeZ(gal, 1, -26); if (gal.z1 > 90) placeZ(gal, 1, 76);
      if (gal.z0 < -120) placeZ(gal, 1, -104);
    } else if (c.shape === 'fab' || c.shape === 'skimmer') {
      /* The bend is z -4.4..0, the legs go south from it, the concourse is
       * north of it with the cargo hall behind. */
      var hr = [{ side: -1, z: 0, dir: -1 }, { side: 1, z: 0, dir: -1 }], e0 = 18;
      spread(hr, 0);
      var legW = out.main = hall('spine', -e0 - W, -e0, low([hr[0]], -40), 0, 'West leg');
      var legE = hall('walk-e', e0, e0 + W, low([hr[1]], -40), 0, 'East leg');
      var bend = hall('bend', -e0, e0, -W, 0, 'The bend');
      c.door(legW, bend, 'x', -e0, -W / 2, W - 0.4, 3.4); c.door(bend, legE, 'x', e0, -W / 2, W - 0.4, 3.4);
      out.conc = c.room('concourse', 'concourse', -13, 13, 0, 20, 6, 'Concourse');
      c.door(bend, out.conc, 'z', 0, 0, 4.4, 3.4);
      out.bar = c.room('bar', 'bar', -25, -13, 4, 16, 3.6, 'The bar');
      c.door(out.conc, out.bar, 'x', -13, 10, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', 13, 23, 3, 13, 3.4, 'Crew hall');
      c.door(out.conc, out.hall, 'x', 13, 8, 2.0, 2.4);
      var pass = hall('spoke-n', -12.9, -10.1, 20, 24, 'Spoke');
      c.door(out.conc, pass, 'z', 20, -11.5, 2.2, 2.6);
      out.cargo = c.room('cargo', 'cargohall', -13, 13, 24, 52.8, 9, 'Cargo hall');
      c.door(pass, out.cargo, 'z', 24, -11.5, 2.2, 2.6);
      out.lobby = c.room('lifts', 'liftlobby', -19, -13, 30, 30 + lob, 3.6, 'Berth lifts');
      c.door(out.lobby, out.cargo, 'x', -13, 30 + lob / 2, 2.6, 2.6);
      out.back = { ox: 5, X: 13, S: 24, H: 50, out: out.cargo };
      fill(hr[0], legW); fill(hr[1], legE);
    } else if (c.shape === 'ground') {
      /* South from the cargo hall, whose south wall is z = 0. The east row
       * starts a third of a bay on, so no two doors face. */
      var first = c.dims(air.length ? air[0] : 0).d, gr = [{ side: -1, z: -2, dir: -1 }, { side: 1, z: -2 - Math.round(Math.min(26, first / 3)), dir: -1 }];
      /* The heavy pads last: they are the deepest and the furthest out. */
      air.sort(function (a, b) { return (c.bays[a].heavy ? 1 : 0) - (c.bays[b].heavy ? 1 : 0) || a - b; });
      spread(gr, 0);
      var gc = out.main = hall('spine', -W / 2, W / 2, low(gr, -30), 0, 'The long walk');
      out.cargo = c.room('cargo', 'cargohall', -12, 12, 0, 18, 9, 'Cargo hall');
      c.door(gc, out.cargo, 'z', 0, 0, W - 0.4, 3.0);
      out.conc = c.room('concourse', 'concourse', -13, 13, 18, 38, 6, 'Concourse');
      c.door(out.cargo, out.conc, 'z', 18, 0, 4.4, 3.2);
      out.bar = c.room('bar', 'bar', -25, -13, 22, 34, 3.6, 'The bar');
      c.door(out.conc, out.bar, 'x', -13, 28, 2.4, 2.4);
      out.hall = c.room('crewhall', 'crewhall', 13, 23, 21, 31, 3.4, 'Crew hall');
      c.door(out.conc, out.hall, 'x', 13, 26, 2.0, 2.4);
      out.lobby = c.room('lifts', 'liftlobby', -18, -12, 9 - lob / 2, 9 + lob / 2, 3.6, 'Berth lifts');
      c.door(out.lobby, out.cargo, 'x', -12, 9, 2.6, 2.6);
      out.back = { ox: 0, X: 12, S: 0, H: 38, out: out.conc };
      fill(gr[0], gc); fill(gr[1], gc);
    }
    out.berths = berths;
    return out;
  }

  /* WINDOWS: a lounge's back wall, and the long walls with nothing behind
   * them: a ring's two cross walks, a yard's gallery across from its bays, the
   * inside of a horseshoe. walk.js flatView draws them. */
  var LOOK = { ring: { 'walk-s': 'z0', 'walk-n': 'z1' }, yard: { spine: 'x1' }, fab: { spine: 'x1', 'walk-e': 'x0', bend: 'z0' }, skimmer: { spine: 'x1', 'walk-e': 'x0', bend: 'z0' } };
  function windows(plan) {
    plan.rooms.forEach(function (r) {
      var side = null, ends, y0 = 0.9, y1 = 3.0;
      if (r.kind === 'place' && r.what === 'lounge') side = { x0: 'x1', x1: 'x0', z0: 'z1', z1: 'z0' }[r.open];
      else if (LOOK[r.walk] && LOOK[r.walk][r.id]) { side = LOOK[r.walk][r.id]; y0 = 0.7; y1 = 3.2; }
      if (!side) return;
      var ax = side[0] === 'x' ? 'z' : 'x', at = r[side], lo = r[ax + '0'] + 0.8, hi = r[ax + '1'] - 0.8, cuts = [], spans = [];
      plan.doors.forEach(function (d) {
        if ((d.a === r.id || d.b === r.id) && d.axis !== ax && Math.abs(d.at - at) < 1e-6) cuts.push([d[ax + '0'] - 1.2, d[ax + '1'] + 1.2]);
      });
      /* Nor through the wall of a room on the other side. */
      plan.rooms.forEach(function (b) {
        if (b === r || r.kind === 'place') return;
        var out = side[1] === '1' ? 1 : -1, gap = (b[side[0] + (out > 0 ? '0' : '1')] - at) * out;
        if (gap > -0.1 && gap < 3 && b[ax + '1'] > r[ax + '0'] && b[ax + '0'] < r[ax + '1']) cuts.push([b[ax + '0'] - 0.6, b[ax + '1'] + 0.6]);
      });
      cuts.sort(function (a, b) { return a[0] - b[0]; }).concat([[hi, hi]]).forEach(function (c) {
        /* In lengths with wall between them. */
        var n = Math.round((c[0] - lo) / 9);
        for (var i = 0; i < Math.max(1, n) && c[0] - lo > 2; i++) {
          var w = (c[0] - lo) / Math.max(1, n);
          spans.push([lo + i * w + 0.4, lo + (i + 1) * w - 0.4]);
        }
        lo = Math.max(lo, c[1]);
      });
      if (spans.length) r.view = { flat: true, side: side, spans: spans, y0: y0, y1: y1, planet: r.walk === 'ring' ? 'z1' : null };
    });
  }

  /* WHICH WAY TO WHAT. Every sign on these decks is worked out from the doors
   * and not written: from (x, z) in `room`, facing `fx, fz`, which way the first
   * doorway on the shortest way to `to` is. '^' ahead, '<' left, '>' right,
   * null behind you or no way. */
  function firstDoor(plan, from, to) {
    var prev = {}, q = [from], id;
    prev[from] = true;
    while (q.length) {
      id = q.shift();
      if (id === to) break;
      for (var i = 0; i < plan.doors.length; i++) {
        var d = plan.doors[i], nx = d.a === id ? d.b : d.b === id ? d.a : null;
        if (!nx || prev[nx] || d.low || d.back) continue;
        prev[nx] = { room: id, door: d }; q.push(nx);
      }
    }
    if (!prev[to] || to === from) return null;
    while (prev[to].room !== from) to = prev[to].room;
    return prev[to].door;
  }
  function arrow(plan, room, x, z, fx, fz, to) {
    var d = firstDoor(plan, room.id, to);
    if (!d) return null;
    var dx = (d.x0 + d.x1) / 2 - x, dz = (d.z0 + d.z1) / 2 - z, ahead = dx * fx + dz * fz, right = dx * fz - dz * fx;
    if (ahead < 0) return null;
    return ahead >= Math.abs(right) * 1.2 ? '^' : right > 0 ? '>' : '<';
  }

  global.StationWalks = { build: build, windows: windows, shapeOf: shapeOf, STAIR: STAIR, stairFloor: stairFloor, stairHead: stairHead, arrow: arrow, firstDoor: firstDoor, H: H, W: W };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.StationWalks;
})(typeof window !== 'undefined' ? window : globalThis);
