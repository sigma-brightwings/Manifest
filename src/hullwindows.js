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
 * has a room against her skin to put glass in.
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
  function skinAt(probe, X, y, z, side) {
    var d = probe.ray(X, y, z, side);
    for (var k = 0; k < 4 && d !== null && d !== undefined; k++) {
      var more = probe.ray(X + side * (d + 0.01), y, z, side);
      if (more === null || more === undefined || more > PLATE) break;
      d += 0.01 + more;
    }
    return d;
  }
  /* ...asked at the four corners first (the reveal's), then across the
   * glass on a 5 by 3 grid, so a strip of her that stands proud in the
   * middle of it is found too: `gin` the nearest, `gout` the furthest. */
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
          if (probe.inside && (probe.inside(X + side * (dc + 0.35), yc, zc) || probe.inside(X + side * (dc + 1.0), yc, zc))) return why('still inside her past the skin');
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
    plan: plan, cut: cut, exterior: exterior, minusRect: minusRect
  };
  global.HullWindows = HullWindows;
  if (typeof module !== 'undefined' && module.exports) module.exports = HullWindows;
})(typeof window !== 'undefined' ? window : globalThis);
