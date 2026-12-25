/* doorstencil.js — the berth's number and the size it takes, stencilled on
 * the station's own doors (2026-12-24).
 *
 * Astra, coming up on a station: "There should not be windows on the doors
 * that open. There should be a large sort of stenciled berth number and its
 * corresponding ship size", and "It should still have the yellow and black
 * caution striping and retain its shape."
 *
 * PAINT, NOT SIGNS. What was here before (render.js letterTheBays,
 * September) was letters built out of glowing boxes, BAY low on one leaf
 * and the number high on the other, and only on the face the bay sees: a
 * ship coming in saw a blank door. This is a stencil sprayed straight on
 * from in front: every stroke is cut to the plate, rib or frame it lands
 * on, so it follows the door's own relief, and it is on both faces, so the
 * way out reads as well as the way in.
 *
 * IT MOVES WITH THE LEAF IT IS ON, because it is that leaf's (`leaf.ink`, a
 * mesh drawn wherever the leaf is drawn). Where a doorway parts sideways
 * the number is on one half and the size on the other; where it parts up
 * and down they are over and under. Nothing is written across the seam, so
 * no figure is ever cut in two and the caution stripe down the seam is left
 * alone. It is geometry like the door it is on, so it is there at every
 * distance the door is and never fades in.
 *
 * IT IS NOT COLLIDED WITH. Paint a hand's breadth thick is nothing to hit,
 * and the leaf's own faces are what a hull meets (render.js leafHit).
 *
 * WHAT IT SAYS. The berth's number is the one the game uses everywhere
 * else (Gen.sortModelBerths' order, from one: the stand's board, the sign
 * on foot, the lift panel), and the size is the art's own class for that
 * berth: L, or S/M. At most stations the one way in from space is the
 * heavy bay's doors, and the small berths lie behind it (`entry`, see
 * Gen.berthRoute), so a pilot sent to berth 2 comes to a door marked 3 L.
 * So under it, smaller, a second line lists the berths reached through
 * that door and their size: 1 2 5 6, S/M. Two heavy berths in by one door
 * (a spine's) share the big line: 3 4 L. A ground site's entrance doors
 * (`entrances`, Gen.berthDoorRoute) list the berths below them the same
 * way. A gate inside the station that belongs to no berth says nothing.
 *
 * THE INK SHOWS ON ANY PAINT. A stencil is put on in whatever will show, so
 * each piece is white or black by the plate under it, and by the livery the
 * plate will be painted in: the Syndicate crushes plating to black and the
 * fleet bleaches it, so one ink could not do for all three. INKS below, and
 * render.js accentSwap asks it.
 *
 * No random draw anywhere: the same door reads the same for ever.
 */
(function (global) {
  'use strict';

  /* ---- the letters ------------------------------------------------------
   * Block capitals with the bridges a cut stencil needs, each a handful of
   * convex pieces in a cell 6 wide (M is 7) and 10 high. */
  var W = 6, H = 10, T = 1.8, C = 1.15, G = 0.42;      // stroke, chamfer, half a bridge
  function R(x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
  /* The corner cells, their outer corner cut off. `w` is the letter's width. */
  function TL() { return [[0, H - T], [T, H - T], [T, H], [C, H], [0, H - C]]; }
  function TR(w) { w = w || W; return [[w - T, H - T], [w, H - T], [w, H - C], [w - C, H], [w - T, H]]; }
  function BL() { return [[C, 0], [T, 0], [T, T], [0, T], [0, C]]; }
  function BR(w) { w = w || W; return [[w - T, 0], [w - C, 0], [w, C], [w, T], [w - T, T]]; }
  /* The same two on the right-hand side of a middle bar centred on y 5. */
  var M0 = 5 - T / 2, M1 = 5 + T / 2;
  function MRu() { return [[W - T, M0], [W - C, M0], [W, M0 + C], [W, M1], [W - T, M1]]; }   // its upright goes up
  function MRd() { return [[W - T, M0], [W, M0], [W, M1 - C], [W - C, M1], [W - T, M1]]; }   // its upright goes down
  function MLu() { return [[C, M0], [T, M0], [T, M1], [0, M1], [0, M0 + C]]; }
  function MLd() { return [[0, M0], [T, M0], [T, M1], [C, M1], [0, M1 - C]]; }
  var mid = W / 2;
  function topBar() { return R(T, H - T, W - T, H); }
  function botBar() { return R(T, 0, W - T, T); }
  var GLYPH = {
    '0': { w: 6, p: [TL(), TR(), BL(), BR(), R(0, T, T, H - T), R(W - T, T, W, H - T),
                     R(T, H - T, mid - G, H), R(mid + G, H - T, W - T, H), R(T, 0, mid - G, T), R(mid + G, 0, W - T, T)] },
    '1': { w: 3.6, p: [R(1.8, 0, 3.6, H), [[0, 7.0], [1.8 - G, 8.0], [1.8 - G, H - 0.2], [0, 8.8]]] },
    '2': { w: 6, p: [TL(), topBar(), TR(), R(0, 7.0, T, H - T), R(W - T, M1, W, H - T), MRu(), R(T + G, M0, W - T, M1),
                     MLd(), R(0, T + 2 * G, T, M0), R(0, 0, W, T)] },
    '3': { w: 6, p: [TL(), topBar(), TR(), R(0, 7.4, T, H - T), R(W - T, M1 + 2 * G, W, H - T), R(2.2, M0, W - C, M1),
                     R(W - T, T, W, M0 - 2 * G), BR(), botBar(), BL(), R(0, T, T, 2.6)] },
    '4': { w: 6, p: [R(0, 2.8, T, H), R(T, 2.8, W - T - 2 * G, 2.8 + T), R(W - T, 0, W, H)] },
    '5': { w: 6, p: [R(0, H - T, W, H), R(0, M0, T, H - T - 2 * G), R(T, M0, W - T - 2 * G, M1), MRd(), R(W - T, T, W, M0),
                     BR(), botBar(), BL(), R(0, T, T, 2.6)] },
    '6': { w: 6, p: [TL(), topBar(), TR(), R(W - T, 7.4, W, H - T), R(0, T, T, H - T), R(T + 2 * G, M0, W - T, M1), MRd(),
                     R(W - T, T, W, M0), BR(), R(mid + G, 0, W - T, T), R(T, 0, mid - G, T), BL()] },
    '7': { w: 6, p: [R(0, H - T, W, H), [[1.3, 0], [3.2, 0], [W, H - T - 2 * G], [W - 1.9, H - T - 2 * G]]] },
    '8': { w: 6, p: [TL(), TR(), R(T, H - T, mid - G, H), R(mid + G, H - T, W - T, H), R(0, M1, T, H - T), R(W - T, M1, W, H - T),
                     MLu(), MRu(), R(T, M0, mid - G, M1), R(mid + G, M0, W - T, M1),
                     R(0, T, T, M0), R(W - T, T, W, M0), BL(), BR(), R(T, 0, mid - G, T), R(mid + G, 0, W - T, T)] },
    '9': { w: 6, p: [TL(), TR(), R(T, H - T, mid - G, H), R(mid + G, H - T, W - T, H), R(0, M1, T, H - T), MLu(),
                     R(T, M0, W - T - 2 * G, M1), R(W - T, T, W, H - T), BR(), botBar(), BL(), R(0, T, T, 2.6)] },
    'B': { w: 6, p: [R(0, 0, T, H), R(T + 2 * G, H - T, W - T, H), TR(), R(W - T, M1, W, H - T), R(T + 2 * G, M0, W - C, M1),
                     R(W - T, T, W, M0), BR(), R(T + 2 * G, 0, W - T, T)] },
    'E': { w: 5.4, p: [R(0, 0, T, H), R(T + 2 * G, H - T, 5.4, H), R(T + 2 * G, M0, 4.8, M1), R(T + 2 * G, 0, 5.4, T)] },
    'R': { w: 6, p: [R(0, 0, T, H), R(T + 2 * G, H - T, W - T, H), TR(), R(W - T, M1, W, H - T), MRu(), R(T + 2 * G, M0, W - T, M1),
                     [[W - T, 0], [W, 0], [W - 1.0, M0 - 2 * G], [W - 1.0 - T, M0 - 2 * G]]] },
    'T': { w: 6, p: [R(0, H - T, W, H), R(mid - T / 2, 0, mid + T / 2, H - T - 2 * G)] },
    'H': { w: 6, p: [R(0, 0, T, H), R(T + 2 * G, M0, W - T - 2 * G, M1), R(W - T, 0, W, H)] },
    'S': { w: 6, p: [TL(), topBar(), TR(), R(W - T, 7.4, W, H - T), R(0, M1, T, H - T), MLu(), R(T, M0, mid - G, M1),
                     R(mid + G, M0, W - T, M1), MRd(), R(W - T, T, W, M0), BR(), botBar(), BL(), R(0, T, T, 2.6)] },
    'M': { w: 7.4, p: [R(0, 0, T, H), R(7.4 - T, 0, 7.4, H),
                       [[T + 2 * G, H], [T + 2 * G, H - 3.0], [3.7, 4.2], [3.7, 7.0]],
                       [[7.4 - T - 2 * G, H], [3.7, 7.0], [3.7, 4.2], [7.4 - T - 2 * G, H - 3.0]]] },
    'L': { w: 5.4, p: [R(0, 0, T, H), R(T + 2 * G, 0, 5.4, T)] },
    '/': { w: 4.6, p: [[[0, 0], [1.7, 0], [4.6, H], [2.9, H]]] },
    '-': { w: 3.6, p: [R(0, M0, 3.6, M1)] },
    ' ': { w: 2.2, p: [] }
  };
  var SPACE = 1.5;                                     // between letters, in the cell's own units
  function textWidth(s, h) {
    var w = 0;
    for (var i = 0; i < s.length; i++) w += (GLYPH[s.charAt(i)] || GLYPH[' ']).w + (i ? SPACE : 0);
    return w * h / H;
  }
  /* `s` with its lower left at (x, y), `h` tall: convex pieces. */
  function textPolys(s, x, y, h, out) {
    var k = h / H, at = x;
    for (var i = 0; i < s.length; i++) {
      var g = GLYPH[s.charAt(i)] || GLYPH[' '];
      for (var p = 0; p < g.p.length; p++) {
        out.push(g.p[p].map(function (q) { return [at + q[0] * k, y + q[1] * k]; }));
      }
      at += (g.w + SPACE) * k;
    }
    return out;
  }

  /* ---- the ink ------------------------------------------------------------
   * One marker colour per kind of paint it can land on: dark plating, light
   * plating, and the hazard gold. Each says what it is under each livery.
   * Black and white in the ordinary wash; white on both of the Syndicate's
   * blacks and black on its red; black on the fleet's pale plate and white
   * on its deep trim. */
  var WHITE = '#efe9dc', BLACK = '#141518';
  var INKS = {
    dark:  { col: '#efe9dc', outlaw: WHITE, fleet: BLACK },
    light: { col: '#141518', outlaw: WHITE, fleet: BLACK },
    gold:  { col: '#141517', outlaw: BLACK, fleet: WHITE }
  };
  var BY_COL = {};
  Object.keys(INKS).forEach(function (k) { BY_COL[INKS[k].col] = INKS[k]; });
  /* The marker's colour under a skin, or null when `col` is not ink. */
  function inkUnder(col, skin) {
    var i = BY_COL[col];
    return i ? (skin === 'outlaw' || skin === 'fleet' ? i[skin] : i.col) : null;
  }
  /* What a face is painted, for the ink: 'dark', 'light', 'gold', 'hazard'
   * (the black of a caution stripe, which is never written over) or null
   * for a lamp or a pane. */
  function paintOf(col) {
    if (typeof col !== 'string' || col.charAt(0) !== '#' || col.length !== 7) return null;
    var n = parseInt(col.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    var sat = d > 1e-9 ? d / (1 - Math.abs(2 * l - 1)) : 0;
    /* The same gold render.js calls trim (ACCENT_*), since that is the paint
     * the two skins turn into their own colour. */
    var hue = d > 1e-9 && mx === r ? 60 * (g - b) / d : -1;
    if (hue >= 35 && hue <= 62 && sat >= 0.45 && l <= 0.62) return 'gold';
    if (l < 0.12) return 'hazard';
    return l > 0.5 ? 'light' : 'dark';
  }

  /* ---- vectors ------------------------------------------------------------ */
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function unit(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function neg(a) { return [-a[0], -a[1], -a[2]]; }

  /* ---- what each door says ------------------------------------------------ */
  function sizeOf(b) {
    var c = b && b.cls;
    if (!c) c = /berthL/.test((b && b.node) || '') ? 'L' : /berthSM/.test((b && b.node) || '') ? 'SM' : '';
    return c === 'SM' ? 'S/M' : c;
  }
  /* 1 2 5 6, and a run of three or more as 1-3. */
  function listed(ns) {
    ns = ns.slice().sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 0; i < ns.length; i++) {
      var j = i;
      while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
      if (j - i >= 2) { out.push(ns[i] + '-' + ns[j]); i = j; } else out.push(String(ns[i]));
    }
    return out.join(' ');
  }
  function sameMid(a, b) {
    return !!a && !!b && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6;
  }
  /* The rows on each door: { berths, size }, the door's own berth's first,
   * with any other of its size that is reached through it (a spine's 3 and
   * 4 are both L and share the nose door), then the rest. */
  function rowsFor(sorted, own, through) {
    var rows = [], by = {}, first = own >= 0 ? sizeOf(sorted[own]) : null;
    (own >= 0 ? [own] : []).concat(through).forEach(function (i) { var s = sizeOf(sorted[i]); (by[s] = by[s] || []).push(i + 1); });
    Object.keys(by).sort(function (a, b) { return (b === first) - (a === first) || (a < b ? -1 : 1); }).forEach(function (s) {
      rows.push({ berths: listed(by[s]), size: s });
    });
    return rows;
  }

  /* Every doorway that has something to say: { rows, n, mid, leaves, hb }.
   * `sorted` is the model's berths in the game's order. */
  function openings(doors, sorted, entrances) {
    var out = [];
    function mine(test) {
      return doors.leaves.filter(function (l) { return !l.car && !l.hatch && !l.inner && l.mesh && l.mesh.f.length && test(l); });
    }
    sorted.forEach(function (b, i) {
      if (!b || !b.mid || !b.normal) return;
      var lv = mine(function (l) { return sameMid(l.berthMid, b.mid); });
      if (!lv.length) return;
      var ap = null;
      (doors.apertures || []).forEach(function (a) { if (sameMid(a.mid, b.mid)) ap = a; });
      var through = [];
      sorted.forEach(function (s, k) { if (k !== i && s && s.entry === i) through.push(k); });
      out.push({ rows: rowsFor(sorted, i, through), n: unit(b.normal), mid: b.mid, leaves: lv, ap: ap, berth: i });
    });
    (entrances || []).forEach(function (e, k) {
      if (!e || !e.mid || !e.node) return;
      var pre = 'leafGroup_' + e.node + '_';
      var lv = mine(function (l) { return String(l.node || '').indexOf(pre) === 0; });
      var to = [];
      sorted.forEach(function (s, i) { if (s && s.door === k) to.push(i); });
      if (!lv.length || !to.length) return;
      out.push({ rows: rowsFor(sorted, -1, to), n: unit(e.normal || [0, 0, 1]), mid: e.mid, leaves: lv, ap: null, entrance: k });
    });
    return out;
  }

  /* ---- the doorway, looked at straight on ---------------------------------- */
  var MARGIN = 0.07;                  // of a half's own size, kept clear all round
  var LIFT = 0.0003;                  // port radii the paint stands off the plate: 40 cm at 1.3 km
  var FACING = 0.6;                   // how squarely a face must look at the pilot to take paint
  var HULL_NEAR = 0.012;              // port radii: the frame's own trim lapping the leaf, not a lamp post off it

  function frameOf(op) {
    var n = op.n, lv = op.leaves, ext = [[Infinity, -Infinity], [Infinity, -Infinity]];
    var u = Math.abs(n[2]) > 0.5 ? null : unit([-n[0] * n[2], -n[1] * n[2], 1 - n[2] * n[2]]);
    if (!u) {
      /* A hatch, read from above as a pad is: its long side is the line. */
      var a = op.ap ? op.ap.basis[0] : unit(cross(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n)), b = cross(n, a);
      var sa = spread(lv, a), sb = spread(lv, b);
      u = sa[1] - sa[0] <= sb[1] - sb[0] ? a : b;
    }
    var r = cross(neg(n), u), o = op.mid;
    /* The clear opening, or the leaves' own reach where nothing measured one. */
    if (op.ap) {
      var k = Math.abs(dot(op.ap.basis[0], r)) > 0.7 ? 0 : 1;
      ext = [[-op.ap.hb[k], op.ap.hb[k]], [-op.ap.hb[1 - k], op.ap.hb[1 - k]]];
      var x0 = dot(o, r), y0 = dot(o, u), sr = spread(lv, r), su = spread(lv, u);
      ext = [[Math.max(ext[0][0], sr[0] - x0), Math.min(ext[0][1], sr[1] - x0)],
             [Math.max(ext[1][0], su[0] - y0), Math.min(ext[1][1], su[1] - y0)]];
    } else {
      var s0 = spread(lv, r), s1 = spread(lv, u);
      ext = [[s0[0] - dot(o, r), s0[1] - dot(o, r)], [s1[0] - dot(o, u), s1[1] - dot(o, u)]];
    }
    /* Which way it parts. Slats that roll away are halves side by side. */
    var up = 0, across = 0;
    lv.forEach(function (l) {
      if (!(l.travel > 0)) return;
      if (Math.abs(dot(l.axis, u)) > 0.7) up++; else if (Math.abs(dot(l.axis, r)) > 0.7) across++;
    });
    return { n: n, u: u, r: r, o: o, ext: ext, stacked: up > across };
  }
  function spread(leaves, a) {
    var lo = Infinity, hi = -Infinity;
    leaves.forEach(function (l) {
      l.mesh.f.forEach(function (f) { f.forEach(function (i) { var d = dot(l.mesh.v[i], a); if (d < lo) lo = d; if (d > hi) hi = d; }); });
    });
    return [lo, hi];
  }

  function middle(m, a) {
    var sum = 0, at = 0;
    m.f.forEach(function (f) {
      for (var t = 1; t + 1 < f.length; t++) {
        var p = m.v[f[0]], q = m.v[f[t]], r = m.v[f[t + 1]];
        var x = cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]), w = Math.sqrt(dot(x, x));
        sum += w; at += w * (dot(p, a) + dot(q, a) + dot(r, a)) / 3;
      }
    });
    return sum ? at / sum : 0;
  }

  /* A picture of the shut door from the side `F.n` looks to: at each cell,
   * how near the nearest leaf face is, what it is painted, which half it is
   * on, and whether the frame laps over it. */
  var KIND = { dark: 1, light: 2, gold: 3, hazard: 4 };
  function look(op, F, hull) {
    var x0 = F.ext[0][0], x1 = F.ext[0][1], y0 = F.ext[1][0], y1 = F.ext[1][1];
    var cell = Math.min(x1 - x0, y1 - y0) / 72;
    cell = Math.max(cell, Math.max(x1 - x0, y1 - y0) / 300);
    var nx = Math.max(4, Math.round((x1 - x0) / cell)), ny = Math.max(4, Math.round((y1 - y0) / cell));
    var P = { x0: x0, y0: y0, cx: (x1 - x0) / nx, cy: (y1 - y0) / ny, nx: nx, ny: ny,
              z: new Float32Array(nx * ny).fill(-Infinity), kind: new Uint8Array(nx * ny), half: new Int8Array(nx * ny), lap: new Uint8Array(nx * ny) };
    var oz = dot(F.o, F.n), ox = dot(F.o, F.r), oy = dot(F.o, F.u);
    function to(v) { return [dot(v, F.r) - ox, dot(v, F.u) - oy, dot(v, F.n) - oz]; }
    P.to = to;
    function fill(a, b, c, put) {
      var lx = Math.min(a[0], b[0], c[0]), hx = Math.max(a[0], b[0], c[0]), ly = Math.min(a[1], b[1], c[1]), hy = Math.max(a[1], b[1], c[1]);
      if (hx < x0 || lx > x1 || hy < y0 || ly > y1) return;
      var den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(den) < 1e-14) return;
      var i0 = Math.max(0, Math.ceil((lx - x0) / P.cx - 0.5)), i1 = Math.min(nx - 1, Math.floor((hx - x0) / P.cx - 0.5));
      var j0 = Math.max(0, Math.ceil((ly - y0) / P.cy - 0.5)), j1 = Math.min(ny - 1, Math.floor((hy - y0) / P.cy - 0.5));
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
        var x = x0 + (i + 0.5) * P.cx, y = y0 + (j + 0.5) * P.cy;
        var wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den;
        var wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den, wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
        put(j * nx + i, wa * a[2] + wb * b[2] + wc * c[2]);
      }
    }
    op.leaves.forEach(function (l) {
      /* Which half a leaf is: where the weight of its plate lies, not the
       * middle of its box, since many a leaf took a sliver of the frame's
       * far side into its box with it. */
      var m = l.mesh, h = middle(m, F.stacked ? F.u : F.r) < (F.stacked ? oy : ox) ? -1 : 1;
      l._half = h;
      m.f.forEach(function (f, fi) {
        var k = KIND[paintOf(m.c && m.c[fi])] || 0;
        for (var t = 1; t + 1 < f.length; t++) {
          fill(to(m.v[f[0]]), to(m.v[f[t]]), to(m.v[f[t + 1]]), function (at, z) {
            if (z > P.z[at]) { P.z[at] = z; P.kind[at] = k; P.half[at] = h; }
          });
        }
      });
    });
    if (hull && hull.f) {
      var v = hull.v;
      for (var fi = 0; fi < hull.f.length; fi++) {
        var f = hull.f[fi], p0 = v[f[0]];
        /* Cheap first: this face is somewhere near the doorway at all. */
        var dx = dot(p0, F.r) - ox, dy = dot(p0, F.u) - oy;
        if (dx < x0 * 4 - 0.1 || dx > x1 * 4 + 0.1 || dy < y0 * 4 - 0.1 || dy > y1 * 4 + 0.1) continue;
        for (var t = 1; t + 1 < f.length; t++) {
          fill(to(p0), to(v[f[t]]), to(v[f[t + 1]]), function (at, z) {
            if (z > P.z[at] && z < P.z[at] + HULL_NEAR) P.lap[at] = 1;
          });
        }
      }
    }
    return P;
  }

  /* Where on one half the lettering can go. Every rectangle on a coarse grid
   * is asked how big the lines would come out in it, and the biggest wins.
   * It has to be the half's own plate nearly all over (0.95: slats have
   * gaps between them), clear of the frame's trim; and one that is all one
   * paint beats one that is not until the letters would shrink past 0.6,
   * because a figure half black on gold and half white on grey reads as
   * neither. A first cut nibbled the worst edge off the half until every
   * edge was clean: a strip of the far leaf along the sill, or the gap
   * between two slats, ate half the doors in the library down to nothing.
   *
   * `lines` are { s, h }, `h` in shares of the block's height and `gap`
   * likewise. `rows` fixes the band [j0, j1], so that the two halves of a
   * door read straight across. Returns { x0, x1, y0, y1, size, score }. */
  var GRID = 24, SOLID = 0.95, MIXED = 0.6;
  function sums(P, h) {
    if (P.sums && P.sums[h]) return P.sums[h];
    var W = P.nx + 1, out = [];
    for (var kind = 0; kind <= 3; kind++) {
      var t = new Int32Array(W * (P.ny + 1));
      for (var j = 0; j < P.ny; j++) for (var i = 0, run = 0; i < P.nx; i++) {
        var a = j * P.nx + i, k = P.kind[a];
        if (P.half[a] === h && !P.lap[a] && k >= 1 && k <= 3 && (!kind || k === kind)) run++;
        t[(j + 1) * W + i + 1] = t[j * W + i + 1] + run;
      }
      out.push(t);
    }
    (P.sums = P.sums || {})[h] = out;
    return out;
  }
  function block(lines, gap) {
    var tall = 0, wide = 0;
    lines.forEach(function (l, i) { tall += l.h + (i ? gap : 0); if (l.s) wide = Math.max(wide, textWidth(l.s, l.h)); });
    return { tall: tall, wide: wide };
  }
  function bestRect(P, F, h, lines, gap, rows) {
    var T = sums(P, h), W = P.nx + 1, need = block(lines, gap), best = null;
    var i0 = 0, i1 = P.nx, j0 = 0, j1 = P.ny;
    if (F.stacked) { var cj = Math.round(-P.y0 / P.cy); if (h < 0) j1 = cj; else j0 = cj; }
    else { var ci = Math.round(-P.x0 / P.cx); if (h < 0) i1 = ci; else i0 = ci; }
    if (i1 - i0 < 4 || j1 - j0 < 4) return null;
    function count(t, a, b, c, d) { return t[d * W + b] - t[c * W + b] - t[d * W + a] + t[c * W + a]; }
    function at(lo, hi, q) { return Math.round(lo + (hi - lo) * q / GRID); }
    var keep = 1 - 2 * MARGIN, whole = (i1 - i0) * (j1 - j0);
    var bands = [];
    if (rows) bands.push(rows);
    else for (var q = 0; q < GRID; q++) for (var r = q + 4; r <= GRID; r++) bands.push([at(j0, j1, q), at(j0, j1, r)]);
    bands.forEach(function (bd) {
      var hh = (bd[1] - bd[0]) * P.cy * keep;
      for (var q = 0; q < GRID; q++) for (var r = q + 4; r <= GRID; r++) {
        var a = at(i0, i1, q), b = at(i0, i1, r), cells = (b - a) * (bd[1] - bd[0]);
        var size = Math.min(hh / need.tall, (b - a) * P.cx * keep / need.wide);
        /* A little for room round it, so the block sits in the middle of
         * the plate and not in the tightest box that would hold it. */
        var top = size * (1 + 0.2 * cells / whole);
        if (best && top <= best.score) continue;
        if (count(T[0], a, b, bd[0], bd[1]) < cells * SOLID) continue;
        var one = 0;
        for (var kd = 1; kd <= 3; kd++) if (count(T[kd], a, b, bd[0], bd[1]) >= cells * SOLID) one = kd;
        var score = one ? top : top * MIXED;
        if (!best || score > best.score) {
          best = { x0: P.x0 + a * P.cx, x1: P.x0 + b * P.cx, y0: P.y0 + bd[0] * P.cy, y1: P.y0 + bd[1] * P.cy, size: size, score: score, rows: bd, kind: one };
        }
      }
    });
    return best;
  }

  /* The block of lines, `size` high to the unit, in the middle of `rect`.
   * On one paint it is one ink: a dark handle across a gold plate stays
   * bare rather than putting a white bar through a black figure. */
  function setLines(rect, lines, gap, size, polys) {
    var need = block(lines, gap), cx = (rect.x0 + rect.x1) / 2, y = (rect.y0 + rect.y1 + need.tall * size) / 2;
    lines.forEach(function (l) {
      var h = l.h * size;
      var from = polys.length;
      if (l.s) textPolys(l.s, cx - textWidth(l.s, h) / 2, y - h, h, polys);
      for (; from < polys.length; from++) polys[from].only = rect.kind;
      y -= h + gap * size;
    });
  }

  /* The whole legend for one side of one door, as convex pieces. */
  function legend(op, F, P) {
    var polys = [], own = op.rows[0], more = op.rows[1];
    if (!own) return polys;
    var head = { s: /[ -]/.test(own.berths) ? 'BERTHS' : 'BERTH', h: 0.18 }, gap = 0.1, a, b;
    if (F.stacked) {
      /* Over and under; `-1` is the lower half. */
      var over = [head, { s: more ? own.berths + '  ' + own.size : own.berths, h: 0.8 }];
      var under = [{ s: more ? more.berths + '  ' + more.size : own.size, h: 0.8 }];
      a = bestRect(P, F, 1, over, gap); b = bestRect(P, F, -1, under, gap);
      if (!a || !b) return polys;
      /* The door's own berth is never the smaller of the two. */
      polys.tall = 0.8 * a.size;
      setLines(a, over, gap, a.size, polys);
      setLines(b, under, gap, Math.min(b.size, a.size * (more ? 0.7 : 1)), polys);
      return polys;
    }
    /* Side by side: numbers on the left half, sizes on the right, on the
     * same lines, so each row reads straight across the seam. */
    var L = [head, { s: own.berths, h: 0.8 }], S = [{ s: '', h: head.h }, { s: own.size, h: 0.8 }];
    if (more) { L.push({ s: more.berths, h: 0.28 }); S.push({ s: more.size, h: 0.28 }); }
    var score = 0;
    [[L, S, -1], [S, L, 1]].forEach(function (w) {
      /* The band that suits one half best, and what the other makes of it. */
      var one = bestRect(P, F, w[2], w[0], gap), two = one && bestRect(P, F, -w[2], w[1], gap, one.rows);
      if (!two || Math.min(one.score, two.score) <= score) return;
      score = Math.min(one.score, two.score);
      a = w[2] < 0 ? one : two; b = w[2] < 0 ? two : one;
    });
    if (!a) return polys;
    /* S/M is a wide word on a narrow leaf. The number need not shrink all
     * the way with it, unless there is a second row to keep level. */
    var size = Math.min(a.size, b.size * (more ? 1 : 1.5));
    polys.tall = 0.8 * size;
    setLines(a, L, gap, size, polys);
    setLines(b, S, gap, Math.min(b.size, a.size), polys);
    return polys;
  }

  /* ---- and laid on the metal ------------------------------------------------
   * Clip a polygon to one side of the line a-b (left of it kept). */
  function clipEdge(poly, a, b) {
    var out = [], ex = b[0] - a[0], ey = b[1] - a[1];
    for (var i = 0; i < poly.length; i++) {
      var p = poly[i], q = poly[(i + 1) % poly.length];
      var dp = ex * (p[1] - a[1]) - ey * (p[0] - a[0]), dq = ex * (q[1] - a[1]) - ey * (q[0] - a[0]);
      if (dp >= 0) out.push(p);
      if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
        var t = dp / (dp - dq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    return out;
  }
  function area(p) {
    var s = 0;
    for (var i = 0; i < p.length; i++) { var q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
    return s / 2;
  }
  function box2(p) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    p.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); });
    return b;
  }

  function spray(op, F, P, polys) {
    if (!polys.length) return 0;
    var made = 0, tol = 0.0012, all = [Infinity, Infinity, -Infinity, -Infinity];
    var strokes = polys.map(function (p) {
      var only = p.only;
      if (area(p) < 0) p = p.slice().reverse();
      var b = box2(p);
      all = [Math.min(all[0], b[0]), Math.min(all[1], b[1]), Math.max(all[2], b[2]), Math.max(all[3], b[3])];
      return { p: p, b: b, only: only };
    });
    op.leaves.forEach(function (l) {
      var m = l.mesh, ink = l.ink || { v: [], f: [], c: [] };
      m.f.forEach(function (f, fi) {
        var kind = paintOf(m.c && m.c[fi]), im = INKS[kind];
        if (!im) return;
        for (var t = 1; t + 1 < f.length; t++) {
          var A = P.to(m.v[f[0]]), B = P.to(m.v[f[t]]), D = P.to(m.v[f[t + 1]]);
          var tb = box2([A, B, D]);
          if (tb[0] > all[2] || tb[2] < all[0] || tb[1] > all[3] || tb[3] < all[1]) continue;
          var nz = cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [D[0] - A[0], D[1] - A[1], D[2] - A[2]]);
          var nl = Math.sqrt(dot(nz, nz));
          if (!(nl > 0) || Math.abs(nz[2]) / nl < FACING) continue;
          var tri = nz[2] > 0 ? [A, B, D] : [A, D, B];
          var zAt = function (x, y) { return A[2] - (nz[0] * (x - A[0]) + nz[1] * (y - A[1])) / nz[2]; };
          for (var s = 0; s < strokes.length; s++) {
            var S = strokes[s];
            if (S.only && S.only !== KIND[kind]) continue;
            if (S.b[0] > tb[2] || S.b[2] < tb[0] || S.b[1] > tb[3] || S.b[3] < tb[1]) continue;
            var piece = S.p;
            for (var e = 0; e < 3 && piece.length > 2; e++) piece = clipEdge(piece, tri[e], tri[(e + 1) % 3]);
            if (piece.length > 2) lay(piece, zAt, im.col, 0);
          }
        }
      });
      /* What of a piece is in front: all of it, none of it, or cut in two
       * and asked again until it is no bigger than the picture's cells. */
      function lay(piece, zAt, col, deep) {
        if (Math.abs(area(piece)) < P.cx * P.cy * 0.02) return;
        var b = box2(piece), i0 = Math.max(0, Math.floor((b[0] - P.x0) / P.cx)), i1 = Math.min(P.nx - 1, Math.floor((b[2] - P.x0) / P.cx));
        var j0 = Math.max(0, Math.floor((b[1] - P.y0) / P.cy)), j1 = Math.min(P.ny - 1, Math.floor((b[3] - P.y0) / P.cy));
        var seen = 0, hid = 0;
        for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
          var x = P.x0 + (i + 0.5) * P.cx, y = P.y0 + (j + 0.5) * P.cy;
          if (P.z[j * P.nx + i] > zAt(x, y) + tol) hid++; else seen++;
        }
        if (!seen) return;
        if (hid && deep < 12 && (b[2] - b[0] > P.cx * 1.5 || b[3] - b[1] > P.cy * 1.5)) {
          var wide = b[2] - b[0] > b[3] - b[1], c = wide ? (b[0] + b[2]) / 2 : (b[1] + b[3]) / 2;
          var p = wide ? [c, 0] : [0, c], q = wide ? [c, 1] : [1, c];
          var one = clipEdge(piece, p, q), two = clipEdge(piece, q, p);
          if (one.length > 2) lay(one, zAt, col, deep + 1);
          if (two.length > 2) lay(two, zAt, col, deep + 1);
          return;
        }
        if (hid > seen) return;
        var base = ink.v.length;
        piece.forEach(function (w) {
          var z = zAt(w[0], w[1]) + LIFT;
          ink.v.push([F.o[0] + F.r[0] * w[0] + F.u[0] * w[1] + F.n[0] * z,
                      F.o[1] + F.r[1] * w[0] + F.u[1] * w[1] + F.n[1] * z,
                      F.o[2] + F.r[2] * w[0] + F.u[2] * w[1] + F.n[2] * z]);
        });
        for (var k = 1; k + 1 < piece.length; k++) { ink.f.push([base, base + k, base + k + 1]); ink.c.push(col); made++; }
      }
      if (ink.f.length) l.ink = ink;
    });
    return made;
  }

  /* Paint every door of a model. `doors` is render.js portDoors' own record
   * ({ hull, leaves, apertures }); each leaf that took paint gets `ink`.
   * Returns what was written where, for the tests. */
  function paint(doors, berths, entrances) {
    var report = [];
    if (!doors || !berths || !berths.length) return report;
    var sorted = berths.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    openings(doors, sorted, entrances).forEach(function (op) {
      var rec = { berth: typeof op.berth === 'number' ? op.berth : null, entrance: typeof op.entrance === 'number' ? op.entrance : null,
                  rows: op.rows, sides: [] };
      var F = frameOf(op);
      /* The refinery's hold gates are given to the nearest berth and stand
       * half a radius along the wall from it: inside, and nobody's door. */
      var sr = spread(op.leaves, F.r), su = spread(op.leaves, F.u);
      var off = Math.max(Math.abs((sr[0] + sr[1]) / 2 - dot(F.o, F.r)) - (sr[1] - sr[0]) / 2,
                         Math.abs((su[0] + su[1]) / 2 - dot(F.o, F.u)) - (su[1] - su[0]) / 2);
      if (off > 0) { rec.skipped = 'a gate inside, not over its berth'; report.push(rec); return; }
      rec.stacked = F.stacked;
      [1, -1].forEach(function (side) {
        /* The other side: turned about the door's own upright, so it reads
         * the right way round from there too. */
        var G2 = side > 0 ? F : { n: neg(F.n), u: F.u, r: neg(F.r), o: F.o, ext: [[-F.ext[0][1], -F.ext[0][0]], F.ext[1]], stacked: F.stacked };
        var P = look(op, G2, doors.hull), polys = legend(op, G2, P);
        rec.sides.push({ side: side, pieces: polys.length, tall: polys.tall || 0, faces: spray(op, G2, P, polys) });
      });
      op.leaves.forEach(function (l) { delete l._half; });
      report.push(rec);
    });
    return report;
  }

  global.DoorStencil = { paint: paint, inkUnder: inkUnder, INKS: INKS, paintOf: paintOf, listed: listed, sizeOf: sizeOf,
                         textWidth: textWidth, textPolys: textPolys, GLYPH: GLYPH };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.DoorStencil;
})(typeof window !== 'undefined' ? window : globalThis);
