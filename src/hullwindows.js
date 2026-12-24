/* hullwindows.js — glass in the rooms that stand against her skin (2026-12-22).
 *
 * Astra: "larger ships should have glass windows in hull-side internal
 * spaces, like crew quarters."
 *
 * WHICH SHIPS. The L and XL hulls (combat.js `size`): the Peregrine, the
 * Cutter, the Longhaul, the Coldwater Tanker, the Meridian, the
 * Leviathan, the Crawler, the Capital and the Carrier. Smaller hulls keep
 * the glass they have (the cockpit's, the turret's).
 *
 * WHICH ROOMS. The ones people live in: the crew quarters, and on the
 * naval and merchant decks (navaldeck.js) berthing, cabins, lounges,
 * dining rooms, messes, the wardroom, the galley, sick bay, offices and
 * ready rooms. A store, a hold, an engine room or a reactor gets none.
 *
 * WHICH WALLS. A room's port or starboard wall, wherever her own skin is
 * close outside it: every corner of the pane must reach her skin within
 * DEPTH (4.5 m) straight out, the four corners within SPREAD (0.5 m) of
 * each other (her skin is not raked or stepped so hard there that flat
 * glass would stand off it), open space beyond the skin, and nothing of hers - no other
 * room on any deck - in the way between. Measured 2026-12-22 (test/
 * hullwindows.test.js prints it): on the Capital and the Carrier the
 * decks are laid in a band down her middle (navaldeck.js NAVAL `hw`), and
 * the nearest living room (her quarters) is 15 m from her side on the
 * Carrier and 12 m on the Capital, her berthing 16 m and 28 m: neither
 * has a room against her skin to put glass in. So those two get rooms
 * built out to it (OUTBOARD LOUNGES, below), and the glass goes there.
 *
 * HOW IT IS SEEN. From inside: the wall is cut round the pane, a reveal
 * (sill, head and jambs) runs from the wall out to her skin, and at the
 * skin the pane itself is a depth-only portal, as the cockpit's glass is
 * (shipdeck.js THE WINDOWS ARE NOT HOLES IN THE MESH): what the world
 * drew behind it is what you see. From outside: a lit pane in a dark
 * frame laid on her skin at the same place, in the hull's own pass. Her
 * skin is not opened from outside (one cut box per mesh, and it is her
 * canopy's), so a window reads as a lit window and not as a view in.
 *
 * WHAT IT COSTS. Worked out once, when her interior is planned (render.js
 * shipInterior), never per frame. Per pane, from inside: about 30
 * triangles in the room mesh and 2 in the portals; from outside: 4 in one
 * small mesh queued beside her hull (one draw call per hull that has
 * any, and only for a hull whose interior is already built). No texture,
 * no new shader, no new pass.
 *
 * Pure and headless: no canvas, no GL. Plan coordinates are shipdeck's:
 * metres, x starboard, y up, z forward, the seated eye at 0.
 */
(function (global) {
  'use strict';

  var DEPTH = 4.5;            // furthest her skin may be from the wall
  var SPREAD = 0.5;           // most her skin may differ between corners
  var BEYOND = 1.5;           // open space needed outside the skin
  var IN_SKIN = 0.03;         // the portal stands this far inside her skin
  var ON_SKIN = 0.05;         // the lit pane, this far outside it
  var FRAME_OUT = 0.06;       // the dark frame round it, this much wider
  var PANE = { w: 1.2, sill: 0.95, head: 1.85, step: 2.6, end: 0.6 };
  /* A DEEP WALL IS SPLAYED (2026-12-22). Between a room's wall and her
   * skin there can be three or four metres of her (the Meridian's cabins,
   * the Leviathan's mess): a straight reveal that deep is a tunnel, and
   * from a step back in the room all you see down it is its far jamb. So
   * the reveal opens outward, SPLAY metres each side per metre of depth
   * (about 17 degrees), like a window in a thick castle wall: the glass at
   * her skin is bigger than the hole in the wall, and the view out is
   * wider. No pane grows into the next one's (half the gap between them,
   * less a hand), nor more than MAX_GROW. */
  var SPLAY = 0.3, MAX_GROW = 0.7;
  /* In the crew quarters the bunks stand down the outboard wall: a
   * porthole at the side of each lower bunk, clear of its reading lamp. */
  var BUNK_PANE = { sill: 0.64, head: 1.08, foot: 0.25, headEnd: 0.42 };
  var LIVING = { berthing: 1, cabin: 1, lounge: 1, dining: 1, mess: 1, wardroom: 1,
                 galley: 1, sickbay: 1, office: 1, ready: 1 };
  var SIZES = { L: 1, XL: 1 };
  var GLASS_LIT = '!#e8c98e', FRAME_COL = '#2c3236';

  function deckFy(p, dk) { return p.deckY && p.deckY[dk] !== undefined ? p.deckY[dk] : p.floorY; }
  function livingKind(r) {
    if (r.kind === 'quarters') return 'quarters';
    if (r.kind === 'naval' && LIVING[r.sub]) return r.sub;
    return null;
  }
  function roomY(p, r) {
    var fy = deckFy(p, r.deck) + (r.y0 || 0);
    return [fy, fy + (r.y1 > 0 ? r.y1 - (r.y0 || 0) : 2.4)];
  }

  /* The candidate panes on one wall of one room, before her hull is
   * asked: { z0, z1, y0, y1 } in plan metres. */
  function candidates(p, r, side, kind) {
    var ys = roomY(p, r), fy = ys[0], cy = ys[1], X = side < 0 ? r.x0 : r.x1, out = [];
    if (kind === 'quarters') {
      if (side !== (r.side || -1)) return out;
      (p.bunkAt || []).forEach(function (b) {
        if (b.inboard) return;
        var z0 = b.z0 + BUNK_PANE.foot, z1 = b.z1 - BUNK_PANE.headEnd;
        if (z1 - z0 < 0.6) return;
        out.push({ z0: z0, z1: z1, y0: fy + BUNK_PANE.sill, y1: fy + BUNK_PANE.head, bunk: true });
      });
      return out;
    }
    var head = Math.min(fy + PANE.head, cy - 0.3), sill = fy + PANE.sill;
    if (head < sill + 0.4) return out;
    var L = r.z1 - r.z0 - 2 * PANE.end;
    if (L < PANE.w) return out;
    var n = Math.max(1, Math.floor((L - PANE.w) / PANE.step) + 1);
    var used = (n - 1) * PANE.step + PANE.w, z = r.z0 + PANE.end + (L - used) / 2;
    for (var i = 0; i < n; i++, z += PANE.step) out.push({ z0: z, z1: z + PANE.w, y0: sill, y1: head });
    /* Not through a door in this wall, nor behind anything that stands
     * against it. */
    return out.filter(function (c) {
      var door = (p.doors || []).some(function (d) {
        if (d.deck !== undefined && r.deck !== undefined && d.deck !== r.deck) return false;
        if (!(d.x0 <= X + 0.2 && d.x1 >= X - 0.2)) return false;
        return d.z1 > c.z0 - 0.3 && d.z0 < c.z1 + 0.3;
      });
      if (door) return false;
      var blocked = (p.items || []).some(function (it) {
        var cn = it.counter;
        if (!cn || (it.deck !== undefined && r.deck !== undefined && it.deck !== r.deck)) return false;
        if (cn[0] > r.x1 || cn[2] < r.x0 || cn[1] > r.z1 || cn[3] < r.z0) return false;
        var near = side > 0 ? cn[2] > X - 0.6 : cn[0] < X + 0.6;
        return near && cn[3] > c.z0 - 0.1 && cn[1] < c.z1 + 0.1;
      });
      return !blocked;
    });
  }

  /* Is the box between the wall and her skin clear of every other room? */
  function tunnelClear(p, r, X, side, depth, c) {
    var xa = Math.min(X, X + side * depth), xb = Math.max(X, X + side * depth);
    return !p.rooms.some(function (q) {
      if (q === r) return false;
      var ys = roomY(p, q);
      if (ys[1] <= c.y0 - 0.05 || ys[0] >= c.y1 + 0.05) return false;
      if (q.z1 + 0.16 <= c.z0 - 0.05 || q.z0 - 0.16 >= c.z1 + 0.05) return false;
      /* The wall the pane is in is this room's, so a neighbour sharing it
       * from the inboard side is not in the way. */
      var qx0 = q.x0 - 0.16, qx1 = q.x1 + 0.16;
      return qx1 > xa + 0.02 && qx0 < xb;
    });
  }

  /* Her skin straight out from each corner of the glass (`o`, at her
   * skin) and its middle: the four corner distances, or null if any is
   * out of reach or they differ by more than SPREAD. */
  /* HER SKIN HAS A THICKNESS IN PLACES (2026-12-22): a plate modelled
   * as a slab, or a strip laid on her side, puts a second face a few
   * centimetres to half a metre past the first. The outermost of a run of
   * faces that close together is her outside. */
  var PLATE = 0.5;
  function skinAt(probe, X, y, z, side, plate) {
    var d = probe.ray(X, y, z, side), pl = plate || PLATE;
    for (var k = 0; k < 4 && d !== null && d !== undefined; k++) {
      var more = probe.ray(X + side * (d + 0.01), y, z, side);
      if (more === null || more === undefined || more > pl) break;
      d += 0.01 + more;
    }
    return d;
  }
  /* ...asked at the four corners first (the reveal's), then across the
   * glass on a 5 by 3 grid, so a strip of her that stands proud in the
   * middle of it is found too: `gin` the nearest, `gout` the furthest. */
  /* Her outside for good: the last face of her along the line, with
   * nothing of her beyond it. Her model has faces inside her (the
   * Carrier's hangar and island walls) that a first hit stops on. */
  function outerSkin(probe, X, y, z, side) {
    var d = probe.ray(X, y, z, side), last = null;
    for (var k = 0; k < 24 && d !== null && d !== undefined; k++) {
      last = d;
      var more = probe.ray(X + side * (d + 0.01), y, z, side);
      if (more === null || more === undefined) break;
      d += 0.01 + more;
    }
    return last;
  }
  function paneSkin(probe, X, side, o) {
    var pts = [[o.y0, o.z0], [o.y0, o.z1], [o.y1, o.z1], [o.y1, o.z0]], g = [];
    for (var a = 0; a < 3; a++) for (var b = 0; b < 5; b++) pts.push([o.y0 + (o.y1 - o.y0) * (a + 0.5) / 3, o.z0 + (o.z1 - o.z0) * (b + 0.5) / 5]);
    for (var i = 0; i < pts.length; i++) {
      var d = skinAt(probe, X, pts[i][0], pts[i][1], side);
      if (!(d > IN_SKIN + 0.01) || d > DEPTH) return null;
      g.push(d);
    }
    var lo = Math.min.apply(null, g), hi = Math.max.apply(null, g);
    if (hi - lo > SPREAD) return null;
    return { g: g.slice(0, 4), gin: lo, gout: hi };
  }

  /* THE PANES. `probe` is her hull, asked in plan metres:
   *   ray(x, y, z, dir) - how far along x (dir +1 starboard, -1 port) from
   *     (x, y, z) to the first face of her model, or null;
   *   inside(x, y, z)  - render.js hullFitter's test.
   * `opts.size` her hull's size letter; any but L and XL gets none. */
  function plan(p, probe, opts) {
    opts = opts || {};
    if (!p || !probe || !probe.ray || !SIZES[opts.size]) return [];
    var panes = [];
    p.rooms.forEach(function (r) {
      var kind = livingKind(r);
      if (!kind || r.walk === false) return;
      [-1, 1].forEach(function (side) {
        var X = side < 0 ? r.x0 : r.x1;
        var cs = candidates(p, r, side, kind);
        cs.forEach(function (c, ci) {
          var why = function (w) { if (opts.why) opts.why.push(r.id + ' ' + (side < 0 ? 'port' : 'stbd') + ' z' + c.z0.toFixed(1) + ': ' + w); };
          if (probe.inside && [[c.y0, c.z0], [c.y0, c.z1], [c.y1, c.z1], [c.y1, c.z0]].some(function (q) {
            return !probe.inside(X - side * 0.05, q[0], q[1]);
          })) return why('wall not inside her');
          var yc = (c.y0 + c.y1) / 2, zc = (c.z0 + c.z1) / 2, dc = skinAt(probe, X, yc, zc, side);
          if (!(dc > IN_SKIN + 0.01) || dc > DEPTH) return why('skin ' + (dc === null ? 'not met' : dc.toFixed(2) + ' m') );
          /* Open space outside, not another plate of her. */
          var past = probe.ray(X + side * (dc + 0.05), yc, zc, side);
          if (past !== null && past !== undefined && past < BEYOND) return why('more of her ' + past.toFixed(2) + ' m past the skin');
          /* ...and what the ray met was her outside, not a plate of her
           * insides: just past it, and a metre past it, is out of her. */
          /* Where nothing at all of her lies further out along the line,
           * that is open space even under something of hers overhead (the
           * Carrier's flight deck over her gallery deck), which the column
           * test would call inside her. */
          var openOut = past === null || past === undefined;
          if (!openOut && probe.inside && (probe.inside(X + side * (dc + 0.35), yc, zc) || probe.inside(X + side * (dc + 1.0), yc, zc))) return why('still inside her past the skin');
          /* How far it may open out before it meets its neighbour's. */
          var room = MAX_GROW;
          if (ci > 0) room = Math.min(room, (c.z0 - cs[ci - 1].z1) / 2 - 0.1);
          if (ci + 1 < cs.length) room = Math.min(room, (cs[ci + 1].z0 - c.z1) / 2 - 0.1);
          var want = Math.max(0, Math.min(dc * SPLAY, room));
          /* Splayed if her skin and her rooms allow it, else straight. */
          var tries = want > 0.05 ? [want, 0] : [0];
          for (var ti = 0; ti < tries.length; ti++) {
            var gz = tries[ti], gy = Math.min(dc * SPLAY, MAX_GROW) * (gz > 0 ? 1 : 0);
            var o = { y0: c.y0 - gy, y1: c.y1 + gy, z0: c.z0 - gz, z1: c.z1 + gz };
            var sk = paneSkin(probe, X, side, o);
            if (!sk) { why((gz ? 'splayed: ' : '') + 'skin uneven or out of reach across the glass'); continue; }
            var g = sk.g, hi = sk.gout;
            if (!tunnelClear(p, r, X, side, hi, o)) { why((gz ? 'splayed: ' : '') + 'another room in the way'); continue; }
            panes.push({ room: r.id, kind: kind, deck: r.deck, side: side, x: X,
                         y0: c.y0, y1: c.y1, z0: c.z0, z1: c.z1,
                         oy0: o.y0, oy1: o.y1, oz0: o.z0, oz1: o.z1, g: g, gin: sk.gin, gout: sk.gout, gc: dc, bunk: !!c.bunk });
            return;
          }
        });
      });
    });
    return panes;
  }

  /* ---- OUTBOARD LOUNGES ON THE WARSHIPS (2026-12-22) ------------------
   * Astra, told that the Capital's and the Carrier's living rooms all sit
   * 12 m and more inside their hulls: "Do something in between, and yeah
   * these ships should have windows on rooms that would logically have
   * them." Not every crew room moved out to her side, then, but the ones
   * a warship would give a view: off the officers' rooms (the wardroom,
   * the offices that are officers' country), a passageway runs out
   * through her side spaces to a lounge against her skin, and the lounge
   * has the windows. Two at most each side, the shortest walks first.
   *
   * Laid on whatever deck plan she has, after navaldeck.js and shipdeck.js
   * navalize have built it, so it follows any change to her decks: a host
   * is an officers' room with nothing of hers outboard of it on its deck;
   * the passageway and the lounge must stand inside her, clear of every
   * other room on any deck, with her side straight beside the lounge.
   * Rooms and doors are the naval decks' own kinds, so shipdeck.js walls,
   * lights and doors them, walk.js walks them and the windows above find
   * them like any other room. */
  var OUTBOARD = { hosts: { wardroom: "Wardroom lounge", office: "Officers' lounge" },
                   depth: 6.0, len: 9.0, skin: 0.8, gap: 0.2, passW: 1.3, minPass: 2.0, maxReach: 42, perSide: 2 };
  function outboard(p, probe, opts) {
    opts = opts || {};
    var O = OUTBOARD, made = [];
    if (!p || !probe || !probe.ray || !probe.inside || !p.naval || !p.decks) return made;
    var DHW = opts.doorHW || 0.45, DH = opts.doorH || 2.0;
    /* Spaces of hers that are not rooms: the Carrier's launch deck, if
     * she has one (draft PR 49's plan.launch: its berths' wells run from
     * stowage up to the launch deckhead, and only the gallery between them
     * is a room). */
    var keep = [];
    var lb = p.launch;
    if (lb && lb.spec && lb.hall && isFinite(lb.stowY) && isFinite(lb.ceilY)) {
      keep.push({ x0: lb.spec.x0, x1: lb.spec.x1 + 0.16, z0: lb.hall.z0, z1: lb.hall.z1, y0: lb.stowY - 0.5, y1: lb.ceilY + 0.5 });
    }
    function clearOf(box, deck, skip) {
      var by0 = box.y0, by1 = box.y1;
      if (keep.some(function (k) {
        return k.y1 > by0 && k.y0 < by1 && k.x1 + 0.15 > box.x0 && k.x0 - 0.15 < box.x1 && k.z1 + 0.15 > box.z0 && k.z0 - 0.15 < box.z1;
      })) return false;
      return !p.rooms.some(function (q) {
        if (skip && skip.indexOf(q) >= 0) return false;
        var ys = roomY(p, q);
        if (ys[1] <= by0 || ys[0] >= by1) return false;
        return q.x1 + 0.15 > box.x0 && q.x0 - 0.15 < box.x1 && q.z1 + 0.15 > box.z0 && q.z0 - 0.15 < box.z1;
      });
    }
    function allInside(box) {
      var ys = [box.y0 + 0.1, box.y1 - 0.1];
      for (var x = box.x0 + 0.1; x <= box.x1 - 0.1 + 1e-9; x += Math.max(0.5, (box.x1 - box.x0 - 0.2) / 8)) {
        for (var z = box.z0 + 0.1; z <= box.z1 - 0.1 + 1e-9; z += Math.max(0.5, (box.z1 - box.z0 - 0.2) / 6)) {
          for (var k = 0; k < 2; k++) if (!probe.inside(x, ys[k], z)) return false;
        }
      }
      return true;
    }
    var cands = [];
    p.rooms.forEach(function (h) {
      if (h.kind !== 'naval' || !O.hosts[h.sub] || h.walk === false) return;
      var ys = roomY(p, h);
      [-1, 1].forEach(function (side) {
        var X = side < 0 ? h.x0 : h.x1;
        /* Nothing of hers outboard of it on this deck, across its length. */
        var outb = p.rooms.some(function (q) {
          if (q === h || q.deck !== h.deck) return false;
          if (q.z1 <= h.z0 || q.z0 >= h.z1) return false;
          return side < 0 ? q.x1 <= h.x0 + 1e-6 : q.x0 >= h.x1 - 1e-6;
        });
        if (outb) return;
        var zc = (h.z0 + h.z1) / 2, y = ys[0] + 1.4;
        /* Her outside for good, through whatever of her stands between
         * (the Carrier's side has a slab of her 1.75 m past her inner
         * plating under the flight deck): the lounge goes out to it. */
        var D = outerSkin(probe, X, y, zc, side);
        if (!(D > O.depth + O.skin + O.gap * 2 + O.minPass) || D > O.maxReach) {
          if (opts.why) opts.why.push(h.id + ' ' + (side < 0 ? 'port' : 'stbd') + ': her side ' + (D === null ? 'not met' : D.toFixed(1) + ' m out'));
          return;
        }
        cands.push({ h: h, side: side, X: X, zc: zc, D: D, ys: ys });
      });
    });
    cands.sort(function (a, b) { return a.D - b.D || a.zc - b.zc; });
    var bySide = { '-1': 0, '1': 0 };
    cands.forEach(function (c) {
      if (bySide[c.side] >= O.perSide) return;
      var s = c.side, X = c.X, ys = c.ys, h = c.h;
      var lzOut = X + s * (c.D - O.skin), lzIn = lzOut - s * O.depth;
      var pIn = X + s * O.gap, pOut = lzIn - s * O.gap;
      var z0 = Math.max(h.z0 + DHW + 0.3, Math.min(h.z1 - DHW - 0.3, c.zc));
      var lounge = { x0: Math.min(lzIn, lzOut), x1: Math.max(lzIn, lzOut), z0: z0 - O.len / 2, z1: z0 + O.len / 2, y0: ys[0], y1: ys[1] };
      var pass = { x0: Math.min(pIn, pOut), x1: Math.max(pIn, pOut), z0: z0 - O.passW / 2, z1: z0 + O.passW / 2, y0: ys[0], y1: ys[1] };
      var no = function (w) { if (opts.why) opts.why.push(h.id + ' ' + (s < 0 ? 'port' : 'stbd') + ': ' + w); };
      if (Math.abs(pOut - pIn) < O.minPass) return no('too close for a passageway');
      if (!allInside(lounge) || !allInside(pass)) return no('not inside her');
      if (!clearOf(lounge, h.deck) || !clearOf(pass, h.deck)) return no('another room in the way');
      /* Her side straight beside the lounge: within a metre at its ends. */
      var sk = [lounge.z0 + 0.5, lounge.z1 - 0.5].map(function (z) { return outerSkin(probe, lzOut, ys[0] + 1.4, z, s); });
      if (sk.some(function (d) { return !(d > 0.2) || d > 1.8; })) return no('her side not straight there (' + sk.map(function (d) { return d === null ? '-' : d.toFixed(2); }).join(', ') + ')');
      /* Not where something stands against the host's wall. */
      if ((p.items || []).some(function (it) {
        var cn = it.counter;
        return cn && it.deck === h.deck && cn[1] < z0 + DHW + 0.8 && cn[3] > z0 - DHW - 0.8 &&
               (s > 0 ? cn[2] > X - 1.0 : cn[0] < X + 1.0) && cn[0] < h.x1 && cn[2] > h.x0;
      })) return no('something against the wall');
      var n = made.length + 1, deck = h.deck, h0 = h.y1;
      var P = { id: h.id + '-out' + n + 'p', kind: 'naval', sub: 'passage', x0: pass.x0, x1: pass.x1, z0: pass.z0, z1: pass.z1,
                y0: 0, y1: h0, label: 'Passageway', deck: deck, outboard: true };
      var L = { id: h.id + '-out' + n, kind: 'naval', sub: 'lounge', x0: lounge.x0, x1: lounge.x1, z0: lounge.z0, z1: lounge.z1,
                y0: 0, y1: h0, label: O.hosts[h.sub], deck: deck, outboard: true };
      var yOff = (p.deckY && p.deckY[deck] !== undefined ? p.deckY[deck] : p.floorY) - p.floorY;
      function door(id, A, B) {
        var Lr = A.x1 <= B.x0 + 1e-6 ? A : B, Rr = Lr === A ? B : A;
        return { id: id, a: A.id, b: B.id, w: DHW * 2, h: DH, slide: true, open: 0, shut: true, deck: deck, naval: true,
                 axis: 'x', wall: [Lr.x1, Rr.x0], at: (Lr.x1 + Rr.x0) / 2, zc: z0,
                 x0: Lr.x1 - 0.8, x1: Rr.x0 + 0.8, z0: z0 - DHW, z1: z0 + DHW, label: '', yOff: yOff, outboard: true };
      }
      var d1 = door(P.id + '-in', h, P), d2 = door(L.id + '-door', P, L);
      [P, L].forEach(function (r) { p.rooms.push(r); if (p.decks[deck] && p.decks[deck].rooms !== p.rooms) p.decks[deck].rooms.push(r); });
      [d1, d2].forEach(function (d) { p.doors.push(d); if (p.decks[deck] && p.decks[deck].doors !== p.doors) p.decks[deck].doors.push(d); });
      bySide[s]++;
      made.push({ host: h.id, lounge: L.id, passage: P.id, side: s, reach: c.D, deck: deck });
    });
    return made;
  }

  /* ---- the inside ---------------------------------------------------- */
  function tri(m, a, b, c, col) {
    var n = m.v.length;
    m.v.push(a, b, c);
    m.f.push([n, n + 1, n + 2]);
    m.c.push(col);
  }
  function quad(m, a, b, c, d, col) { tri(m, a, b, c, col); tri(m, a, c, d, col); }
  /* A convex polygon clipped to one side of an axis plane: `ax` 1 (y) or
   * 2 (z), keep where sign * (v[ax] - val) >= 0. */
  function clip(poly, ax, val, sign) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var da = sign * (a[ax] - val), db = sign * (b[ax] - val);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        var t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
    }
    return out;
  }
  function area(poly) {
    var s = 0;
    for (var i = 1; i + 1 < poly.length; i++) {
      var a = poly[0], b = poly[i], c = poly[i + 1];
      s += ((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])) / 2;
    }
    return Math.abs(s);
  }
  /* A triangle less an axis-aligned rectangle in (y, z): up to four
   * convex pieces round it. */
  function minusRect(t, w) {
    var below = clip(t, 2, w.z0, -1), above = clip(t, 2, w.z1, 1);
    var mid = clip(clip(t, 2, w.z0, 1), 2, w.z1, -1);
    return [below, above, clip(mid, 1, w.y0, -1), clip(mid, 1, w.y1, 1)]
      .filter(function (q) { return q.length >= 3 && area(q) > 1e-7; });
  }

  /* CUT THE ROOM ROUND EACH PANE, and give it its reveal and its glass.
   * Called by shipdeck.js meshes last of all, on the finished room mesh,
   * so it works whichever builder laid the wall (quartersMesh, navalMesh)
   * and wherever that deck was moved to. A pane whose wall is not found
   * in the mesh where the plan says it is (it is not cut, and no glass is
   * put there) is marked `dropped`. Returns how many were put in. */
  function cut(room, portals, pal, p) {
    var panes = (p && p.hullWindows) || [], put = 0;
    if (!panes.length || !room || !room.f) return 0;
    var reveal = pal.rib || '#555', sillCol = pal.console || reveal, trim = pal.rib || '#444';
    panes.forEach(function (w) {
      var X = w.x, s = w.side, wallTris = [], decals = [];
      var rect = { y0: w.y0, y1: w.y1, z0: w.z0, z1: w.z1 };
      var full = (w.y1 - w.y0) * (w.z1 - w.z0), covered = 0;
      for (var i = 0; i < room.f.length; i++) {
        var f = room.f[i], a = room.v[f[0]], b = room.v[f[1]], c = room.v[f[2]];
        if (Math.abs(a[0] - b[0]) > 1e-4 || Math.abs(a[0] - c[0]) > 1e-4) continue;
        var off = (X - a[0]) * s;                         // + is into the room
        if (off < -0.004 || off > 0.015) continue;
        var ymin = Math.min(a[1], b[1], c[1]), ymax = Math.max(a[1], b[1], c[1]);
        var zmin = Math.min(a[2], b[2], c[2]), zmax = Math.max(a[2], b[2], c[2]);
        if (ymax <= w.y0 || ymin >= w.y1 || zmax <= w.z0 || zmin >= w.z1) continue;
        var inRect = clip(clip(clip(clip([a, b, c], 2, w.z0, 1), 2, w.z1, -1), 1, w.y0, 1), 1, w.y1, -1);
        if (inRect.length < 3 || area(inRect) < 1e-7) continue;
        if (Math.abs(off) < 0.004) { wallTris.push(i); covered += area(inRect); } else decals.push(i);
      }
      if (covered < full * 0.97) { w.dropped = 'no wall'; return; }
      /* The wall, and anything laid flat on it there, less the pane. */
      var gone = {};
      wallTris.concat(decals).forEach(function (i) {
        gone[i] = true;
        var f = room.f[i], col = room.c[i];
        minusRect([room.v[f[0]], room.v[f[1]], room.v[f[2]]], rect).forEach(function (q) {
          for (var k = 1; k + 1 < q.length; k++) tri(room, q[0], q[k], q[k + 1], col);
        });
      });
      var nf = [], nc = [];
      for (var j = 0; j < room.f.length; j++) if (!gone[j]) { nf.push(room.f[j]); nc.push(room.c[j]); }
      room.f = nf; room.c = nc;
      /* The reveal, wall to skin: sill, head and jambs. */
      var P = [[X, w.y0, w.z0], [X, w.y0, w.z1], [X, w.y1, w.z1], [X, w.y1, w.z0]];
      /* The glass flat, at the nearest of her skin across it: everything
       * past that is her, and from inside nothing of her is drawn. */
      var O = [[w.oy0, w.oz0], [w.oy0, w.oz1], [w.oy1, w.oz1], [w.oy1, w.oz0]], gin = w.gin;
      var Q = O.map(function (q) { return [X + s * (gin - IN_SKIN), q[0], q[1]]; });
      quad(room, P[0], P[1], Q[1], Q[0], sillCol);
      quad(room, P[3], P[2], Q[2], Q[3], reveal);
      quad(room, P[0], P[3], Q[3], Q[0], reveal);
      quad(room, P[1], P[2], Q[2], Q[1], reveal);
      /* A frame round the opening on the room's side. */
      var xf = X - s * 0.006, t = 0.05;
      quad(room, [xf, w.y0 - t, w.z0 - t], [xf, w.y0 - t, w.z1 + t], [xf, w.y0, w.z1 + t], [xf, w.y0, w.z0 - t], trim);
      quad(room, [xf, w.y1, w.z0 - t], [xf, w.y1, w.z1 + t], [xf, w.y1 + t, w.z1 + t], [xf, w.y1 + t, w.z0 - t], trim);
      quad(room, [xf, w.y0, w.z0 - t], [xf, w.y0, w.z0], [xf, w.y1, w.z0], [xf, w.y1, w.z0 - t], trim);
      quad(room, [xf, w.y0, w.z1], [xf, w.y0, w.z1 + t], [xf, w.y1, w.z1 + t], [xf, w.y1, w.z1], trim);
      /* And the glass, at her skin: depth only. */
      if (portals) quad(portals, Q[0], Q[1], Q[2], Q[3], '#000000');
      put++;
    });
    /* Only what the faces still use. */
    var used = {}, map = {}, nv = [];
    room.f.forEach(function (f) { f.forEach(function (k) { used[k] = true; }); });
    for (var k = 0; k < room.v.length; k++) if (used[k]) { map[k] = nv.length; nv.push(room.v[k]); }
    room.v = nv;
    room.f = room.f.map(function (f) { return [map[f[0]], map[f[1]], map[f[2]]]; });
    return put;
  }

  /* ---- the outside ---------------------------------------------------
   * Each pane laid on her skin, in plan metres: a dark frame and the lit
   * glass a centimetre proud of it. render.js moves it into her model's
   * units. Panes the room had no wall for are left out, so a window seen
   * from outside is always one you can look out of. */
  function exterior(p) {
    var m = { v: [], f: [], c: [] };
    ((p && p.hullWindows) || []).forEach(function (w) {
      if (w.dropped) return;
      /* Flat, on the furthest of her skin across it: where her side
       * carries the model's own window strips proud of the plate (the
       * Meridian's), the pane is laid on their faces, never under them. */
      var s = w.side, X = w.x, gout = w.gout;
      var at = function (k, y, z, off) { return [X + s * (gout + off), y, z]; };
      var e = FRAME_OUT, o1 = ON_SKIN - 0.012, o2 = ON_SKIN;
      quad(m, at(0, w.oy0 - e, w.oz0 - e, o1), at(1, w.oy0 - e, w.oz1 + e, o1), at(2, w.oy1 + e, w.oz1 + e, o1), at(3, w.oy1 + e, w.oz0 - e, o1), FRAME_COL);
      quad(m, at(0, w.oy0, w.oz0, o2), at(1, w.oy0, w.oz1, o2), at(2, w.oy1, w.oz1, o2), at(3, w.oy1, w.oz0, o2), GLASS_LIT);
    });
    return m.f.length ? m : null;
  }

  var HullWindows = {
    DEPTH: DEPTH, SPREAD: SPREAD, BEYOND: BEYOND, IN_SKIN: IN_SKIN, ON_SKIN: ON_SKIN,
    PANE: PANE, BUNK_PANE: BUNK_PANE, SPLAY: SPLAY, MAX_GROW: MAX_GROW, LIVING: LIVING, SIZES: SIZES,
    OUTBOARD: OUTBOARD, outboard: outboard,
    plan: plan, cut: cut, exterior: exterior, minusRect: minusRect
  };
  global.HullWindows = HullWindows;
  if (typeof module !== 'undefined' && module.exports) module.exports = HullWindows;
})(typeof window !== 'undefined' ? window : globalThis);
