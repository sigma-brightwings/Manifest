/* consolekit.js - what the crew sit at (2026-12-24).
 *
 * Astra, of the stations aboard: "both very low quality in their textures,
 * as well as not being interactable ... These should have proper textures
 * for the room and the console." What was there was a grey box with two
 * flat lit blocks on a sloped sheet and a seat made of two more boxes.
 *
 * This is the furniture: the bridge's consoles, the turret's seat and
 * sight, the science station, and the linings of the two rooms that are
 * there for a station's sake. Every face carries a MATERIAL (`mat`) and
 * its own metres (`uvq`), and gl.js consMat draws the material from those:
 * brushed sheet with seams and screws, banks of keys, scopes that sweep,
 * padded leather, quilted sound-proofing. No image files, which is the
 * house rule and also why a second copy of a console
 * costs a few kilobytes and not a texture.
 *
 * SHAPE AND PICTURE ARE SPLIT WHERE THE EYE SPLITS THEM. What has an
 * outline is modelled - the hood, the cheeks, the bezels, the arms of the
 * chair, the grips on the sight - because a painted edge goes flat the
 * moment you walk past it. What is on a surface is painted.
 *
 * It says nothing about what a console DOES (main.js openStation), and it
 * stands where shipdeck.js planned it: nothing here is outside the box
 * plan() put in the way of your feet, except a seat's arms by a hand.
 *
 * All in one mesh for the ship (shipdeck.js kitMesh), so one draw call.
 * Pure: no canvas, no GL, no draws of chance - a console's variation is
 * read off where it stands.
 */
(function (global) {
  'use strict';

  /* gl.js consMat's codes. A face's fraction on top of one is its own
   * variation, so two scopes side by side are not one scope twice. */
  var MAT = { panel: 20, keys: 21, scope: 22, plot: 23, table: 24, terrain: 25, sight: 26, dials: 27,
              pad: 28, grille: 29, rubber: 30, quilt: 31, spectrum: 32 };

  function mesh() { return { v: [], f: [], c: [], mat: [], uvq: [] }; }
  function vary(p) {
    var h = Math.sin(p[0] * 12.9898 + p[1] * 78.233 + p[2] * 37.719) * 43758.5453;
    return 0.02 + 0.95 * (h - Math.floor(h));
  }
  /* A flat quad, its corners bottom left, bottom right, top right, top left
   * as whoever faces it sees them: that is which way up its picture goes. */
  function quad(m, a, b, c, d, col, mat) {
    var uv = global.Walk.quadUV([a, b, c, d]), n = m.v.length, lit = String(col).charAt(0) === '!';
    var code = lit || !mat ? 0 : MAT[mat] + vary(a);
    m.v.push(a, b, c, a, c, d);
    m.uvq.push(uv[0], uv[1], uv[2], uv[0], uv[2], uv[3]);
    m.f.push([n, n + 1, n + 2], [n + 3, n + 4, n + 5]);
    m.c.push(col, col);
    m.mat.push(code, code);
  }
  function tri(m, a, b, c, col, mat) {
    var uv = global.Walk.quadUV([a, b, c]), n = m.v.length;
    m.v.push(a, b, c); m.uvq.push(uv[0], uv[1], uv[2]);
    m.f.push([n, n + 1, n + 2]); m.c.push(col); m.mat.push(mat ? MAT[mat] + vary(a) : 0);
  }

  function hex(c) { c = String(c).replace('!', ''); return [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16); }); }
  function mix(a, b, t) {
    var A = hex(a), B = hex(b);
    return '#' + A.map(function (v, i) { return ('0' + Math.round(v * (1 - t) + B[i] * t).toString(16)).slice(-2); }).join('');
  }

  /* THE PALETTE'S OWN COLOURS, A STEP UP. The rooms' console grey is within
   * a few percent of their wall grey, so a console read as a bulge in the
   * wall; its shell is lifted off both here, and its recesses go darker. */
  function tones(pal) {
    return {
      shell: mix(pal.console, '#9aa6b2', 0.34), panel: mix(pal.console, '#9aa6b2', 0.18), dark: mix(pal.glare, '#000000', 0.15),
      edge: mix(pal.console, '#c4ccd4', 0.55), rail: mix(pal.rib, '#aab4be', 0.35), rubber: mix(pal.passFloor, '#15181c', 0.55),
      seat: pal.seat, pad: pal.seatPad, trim: pal.trim, light: pal.light, wall: mix(pal.passWall, '#a3adb8', 0.20),
      quilt: mix(pal.passWall, pal.blanket || pal.seatPad, 0.35), hazard: pal.hazard, hazardDark: pal.hazardDark
    };
  }
  /* What each station is for, in light: engineering amber, gunnery red (as
   * they always were, ROLE_SCREEN in shipdeck.js), science teal. */
  var ROLE = {
    engineer: { ink: '#e6a03c', two: '#6fd092', main: 'table', side: 'plot' },
    gunner: { ink: '#e8574a', two: '#e8b04a', main: 'sight', side: 'scope' },
    science: { ink: '#58d8c8', two: '#86b6ff', main: 'terrain', side: 'scope' },
    fleet: { ink: '#9ab4ff', two: '#f0d078', main: 'scope', side: 'table' },
    crew: { ink: '#5ab4dc', two: '#6fd092', main: 'scope', side: 'table' }
  };

  /* ---- A PLACE TO STAND AND FACE ------------------------------------------
   * Everything below is laid out as whoever uses it sees it: `u` to their
   * right, `y` up, `d` out from the wall towards them. A place turns that
   * into the ship's metres. */
  function atWall(o) {             // o: origin on the wall [x, z], face: the way they look [x, z]
    var fx = o.face[0], fz = o.face[1];
    /* Facing forward (+z) their right is starboard (+x). */
    return function (u, y, d) { return [o.at[0] + fz * u - fx * d, y, o.at[1] - fx * u - fz * d]; };
  }
  /* A box in a place's own terms; `skip` leaves out faces never seen. */
  function box(m, P, u0, y0, d0, u1, y1, d1, col, mat, o) {
    o = o || {};
    var top = o.top || [col, mat], front = o.front || [col, mat], skip = o.skip || '';
    if (skip.indexOf('f') < 0) quad(m, P(u0, y0, d1), P(u1, y0, d1), P(u1, y1, d1), P(u0, y1, d1), front[0], front[1]);
    if (skip.indexOf('b') < 0) quad(m, P(u1, y0, d0), P(u0, y0, d0), P(u0, y1, d0), P(u1, y1, d0), col, mat);
    if (skip.indexOf('t') < 0) quad(m, P(u0, y1, d1), P(u1, y1, d1), P(u1, y1, d0), P(u0, y1, d0), top[0], top[1]);
    if (skip.indexOf('u') < 0) quad(m, P(u0, y0, d0), P(u1, y0, d0), P(u1, y0, d1), P(u0, y0, d1), col, mat);
    if (skip.indexOf('s') < 0) {
      quad(m, P(u0, y0, d0), P(u0, y0, d1), P(u0, y1, d1), P(u0, y1, d0), col, mat);
      quad(m, P(u1, y0, d1), P(u1, y0, d0), P(u1, y1, d0), P(u1, y1, d1), col, mat);
    }
  }
  /* A disc, eight sides: a chair's foot, a turntable. */
  function drum(m, P, u, d, y0, y1, r, col, mat, topCol, topMat) {
    var N = 10, i, a, b;
    for (i = 0; i < N; i++) {
      a = i / N * Math.PI * 2; b = (i + 1) / N * Math.PI * 2;
      var A = [u + Math.cos(a) * r, d + Math.sin(a) * r], B = [u + Math.cos(b) * r, d + Math.sin(b) * r];
      quad(m, P(A[0], y0, A[1]), P(B[0], y0, B[1]), P(B[0], y1, B[1]), P(A[0], y1, A[1]), col, mat);
      tri(m, P(u, y1, d), P(A[0], y1, A[1]), P(B[0], y1, B[1]), topCol || col, topMat);
    }
  }

  /* THE CHAIR. Its pan and back where the old one's were, so a body sits
   * in it exactly as it did; what is new is that it looks sat in: padded,
   * piped, a headrest, arms with a pad of keys on the one. `d` is how far
   * its middle is from the wall it faces. */
  function chair(m, P, T, fy, d, o) {
    o = o || {};
    drum(m, P, 0, d, fy + 0.002, fy + 0.035, 0.27, T.rail, 'panel', T.rubber, 'rubber');
    box(m, P, -0.05, fy + 0.035, d - 0.05, 0.05, fy + 0.29, d + 0.05, T.rail, 'panel', { skip: 'tu' });
    box(m, P, -0.23, fy + 0.29, d - 0.23, 0.23, fy + 0.36, d + 0.24, T.dark, 'panel', { skip: 't' });
    box(m, P, -0.22, fy + 0.36, d - 0.22, 0.22, fy + 0.455, d + 0.22, T.seat, 'pad', { top: [T.pad, 'pad'], front: [T.seat, 'pad'], skip: 'u' });
    /* The back leans a little away from you: a flat slab standing dead
     * upright is what made the old one read as a crate. */
    var b0 = d + 0.215, lean = 0.055, y0 = fy + 0.44, y1 = fy + 1.10, w = 0.215, th = 0.075;
    function L(u, y, k) { return P(u, y, b0 + lean * (y - y0) / (y1 - y0) + k); }
    quad(m, L(w, y0, 0), L(-w, y0, 0), L(-w, y1, 0), L(w, y1, 0), T.pad, 'pad');
    quad(m, L(-w - 0.012, y0, th), L(w + 0.012, y0, th), L(w + 0.012, y1 + 0.012, th), L(-w - 0.012, y1 + 0.012, th), T.seat, 'panel');
    quad(m, L(-w, y0, 0), L(-w - 0.012, y0, th), L(-w - 0.012, y1 + 0.012, th), L(-w, y1, 0), T.seat, 'pad');
    quad(m, L(w + 0.012, y0, th), L(w, y0, 0), L(w, y1, 0), L(w + 0.012, y1 + 0.012, th), T.seat, 'pad');
    quad(m, L(w, y1, 0), L(-w, y1, 0), L(-w - 0.012, y1 + 0.012, th), L(w + 0.012, y1 + 0.012, th), T.seat, 'pad');
    var hy = y1 + 0.03;
    box(m, P, -0.035, y1, b0 + lean + 0.02, 0.035, hy + 0.02, b0 + lean + 0.05, T.rail, 'panel', { skip: 'tu' });
    box(m, P, -0.13, hy, b0 + lean - 0.005, 0.13, hy + 0.15, b0 + lean + 0.07, T.pad, 'pad');
    /* The arms, on posts off the pan. */
    [-1, 1].forEach(function (s) {
      var a = s * 0.235, b = s * 0.30, lo = Math.min(a, b), hi = Math.max(a, b);
      box(m, P, lo + 0.015, fy + 0.33, d + 0.06, hi - 0.015, fy + 0.64, d + 0.11, T.rail, 'panel', { skip: 'tu' });
      box(m, P, lo, fy + 0.64, d - 0.13, hi, fy + 0.675, d + 0.19, T.seat, 'pad', { top: s === (o.keys || 1) ? [T.seat, 'pad'] : [T.pad, 'pad'] });
    });
  }

  /* THE FACE OF A CONSOLE: a sheet from (d0, y0) up and back to (d1, y1),
   * and things set on it by how far along and how far up they are. */
  function face(m, P, W, d0, y0, d1, y1) {
    var L = Math.hypot(d0 - d1, y1 - y0), nd = (y1 - y0) / L, ny = (d0 - d1) / L;
    function F(u, v, o) { return P(-W / 2 + W * u, y0 + (y1 - y0) * v + ny * (o || 0), d0 + (d1 - d0) * v + nd * (o || 0)); }
    return {
      F: F, L: L,
      patch: function (u0, u1, v0, v1, o, col, mat) { quad(m, F(u0, v0, o), F(u1, v0, o), F(u1, v1, o), F(u0, v1, o), col, mat); },
      /* A thing standing `o` proud of the sheet, with its four edges: a
       * bezel you can see the thickness of. */
      block: function (u0, u1, v0, v1, o, col, mat, side) {
        quad(m, F(u0, v0, o), F(u1, v0, o), F(u1, v1, o), F(u0, v1, o), col, mat);
        quad(m, F(u0, v0, 0), F(u1, v0, 0), F(u1, v0, o), F(u0, v0, o), side);
        quad(m, F(u0, v1, o), F(u1, v1, o), F(u1, v1, 0), F(u0, v1, 0), side);
        quad(m, F(u0, v0, 0), F(u0, v0, o), F(u0, v1, o), F(u0, v1, 0), side);
        quad(m, F(u1, v0, o), F(u1, v0, 0), F(u1, v1, 0), F(u1, v1, o), side);
      }
    };
  }

  /* A BRIDGE STATION, against a side wall. The box, the slope and the seat
   * are where they always were (shipdeck.js stationScreen lays a live page
   * over the slope on a conning tower, `live`, and is measured from them). */
  function station(m, pal, o) {
    var st = o.st, s = st.side, fy = o.fy, T = tones(pal), R = ROLE[st.role] || ROLE.crew;
    var P = atWall({ at: [s * o.sideX, st.z], face: [s, 0] });
    var D = o.con, W = 0.86, H = W / 2 + 0.02, dy = fy + 0.76, ty = fy + 1.50;
    /* The plinth, the cabinet on it, its two doors, a grille to breathe. */
    box(m, P, -H + 0.03, fy + 0.002, 0, H - 0.03, fy + 0.09, D - 0.045, T.dark, null, { skip: 'btu' });
    box(m, P, -H, fy + 0.09, 0, H, dy - 0.045, D, T.shell, 'panel', { skip: 'bt' });
    [-1, 1].forEach(function (k) {
      var a = k < 0 ? -H + 0.035 : 0.012, b = k < 0 ? -0.012 : H - 0.035;
      quad(m, P(a, fy + 0.30, D + 0.006), P(b, fy + 0.30, D + 0.006), P(b, dy - 0.075, D + 0.006), P(a, dy - 0.075, D + 0.006), T.panel, 'panel');
      quad(m, P(a, fy + 0.125, D + 0.006), P(b, fy + 0.125, D + 0.006), P(b, fy + 0.27, D + 0.006), P(a, fy + 0.27, D + 0.006), T.panel, 'grille');
      box(m, P, k * 0.045 - 0.008, fy + 0.46, D, k * 0.045 + 0.008, fy + 0.60, D + 0.026, T.edge, null, { skip: 'b' });
    });
    /* The desk's lip, a hand's rest, with the ship's own light under it. */
    box(m, P, -H - 0.01, dy - 0.045, 0, H + 0.01, dy, D + 0.028, T.edge, 'panel', { skip: 'b' });
    quad(m, P(-H + 0.05, dy - 0.062, D + 0.008), P(H - 0.05, dy - 0.062, D + 0.008), P(H - 0.05, dy - 0.050, D + 0.008), P(-H + 0.05, dy - 0.050, D + 0.008), T.trim);
    var F = face(m, P, W, D, dy, 0.06, ty);
    F.patch(0, 1, 0, 1, 0, T.shell, 'panel');
    /* Keys and gauges along the bottom of the slope, by your hands. */
    F.block(0.05, 0.62, 0.045, 0.235, 0.009, R.ink, 'keys', T.dark);
    F.block(0.66, 0.95, 0.045, 0.235, 0.009, R.two, 'dials', T.dark);
    if (!o.live) {
      F.block(0.06, 0.60, 0.29, 0.84, 0.014, R.ink, R.main, T.dark);
      F.block(0.64, 0.94, 0.49, 0.84, 0.014, R.two, R.side, T.dark);
      F.block(0.64, 0.94, 0.29, 0.455, 0.009, R.two, 'keys', T.dark);
    } else F.patch(0.06, 0.94, 0.28, 0.84, 0.004, T.dark);          // the live page's own dark glass is laid over this
    F.patch(0.06, 0.94, 0.885, 0.945, 0.004, R.ink, 'table');
    /* Cheeks, a finger proud of the slope, so the face is set into them. */
    [-1, 1].forEach(function (k) {
      var a = k * W / 2, b = k * H, pr = 0.035;
      var lo = [D + pr * 0.6, dy], hi = [0.06 + pr, ty + 0.02];
      [a, b].forEach(function (u) {
        quad(m, P(u, dy, 0), P(u, lo[1], lo[0]), P(u, hi[1], hi[0]), P(u, hi[1], 0), T.shell, 'panel');
      });
      quad(m, P(Math.min(a, b), lo[1], lo[0]), P(Math.max(a, b), lo[1], lo[0]), P(Math.max(a, b), hi[1], hi[0]), P(Math.min(a, b), hi[1], hi[0]), T.edge);
    });
    /* The hood over the glass, lit underneath. */
    box(m, P, -H, ty + 0.02, 0, H, ty + 0.06, 0.17, T.shell, 'panel', { skip: 'b' });
    quad(m, P(-H + 0.08, ty + 0.018, 0.09), P(H - 0.08, ty + 0.018, 0.09), P(H - 0.08, ty + 0.018, 0.12), P(-H + 0.08, ty + 0.018, 0.12), T.light);
    /* The seat and the mat under it. */
    var d = D + o.seat / 2;
    quad(m, P(-0.46, fy + 0.004, D + 0.66), P(0.46, fy + 0.004, D + 0.66), P(0.46, fy + 0.004, D - 0.02), P(-0.46, fy + 0.004, D - 0.02), T.rubber, 'rubber');
    chair(m, P, T, fy, d);
  }

  /* THE BRIDGE'S WALL OVER THE STATIONS: sound-proofing, one run of it a
   * side, where there is wall to put it on (a conning tower has glass
   * there). A patch a station was tried first and read as tiles somebody
   * had stuck up. */
  function bridge(m, pal, o) {
    if (o.tower) return;
    var T = tones(pal), y0 = o.fy + 1.60, y1 = Math.min(o.cy - 0.08, o.fy + 2.15);
    if (y1 - y0 < 0.2) return;
    [-1, 1].forEach(function (s) {
      var zs = o.stations.filter(function (st) { return st.side === s; }).map(function (st) { return st.z; });
      if (!zs.length) return;
      var z0 = Math.max(o.deck.z0 + 0.03, Math.min.apply(null, zs) - 0.56), z1 = Math.min(o.deck.z1 - 0.03, Math.max.apply(null, zs) + 0.56);
      var P = atWall({ at: [s * o.sideX, (z0 + z1) / 2], face: [s, 0] }), h = (z1 - z0) / 2;
      quad(m, P(-h, y0, 0.012), P(h, y0, 0.012), P(h, y1, 0.012), P(-h, y1, 0.012), T.quilt, 'quilt');
      box(m, P, -h, y1, 0, h, y1 + 0.03, 0.03, T.edge, null, { skip: 'bt' });
      box(m, P, -h, y0 - 0.03, 0, h, y0, 0.03, T.edge, null, { skip: 'bu' });
    });
  }

  /* A ROOM'S LININGS, laid a finger's width inside the shell shipdeck.js
   * builds: sheet to waist height, a rail, quilting above it, a rubber
   * floor with the plates showing round its edge. Round the door, and round
   * any pane in the wall. */
  function lining(m, pal, o) {
    var r = o.r, T = tones(pal), e = 0.012, y0 = o.fy + 0.09, yr = o.fy + 0.98, y1 = o.top - 0.10;
    var upper = o.style === 'gun' ? 'panel' : 'quilt', upCol = o.style === 'gun' ? T.wall : T.quilt;
    /* One stretch of wall, `a` to `b` along it. */
    function run(P, a, b) {
      if (b - a < 0.12) return;
      quad(m, P(a, y0, e), P(b, y0, e), P(b, yr, e), P(a, yr, e), T.wall, 'panel');
      box(m, P, a, yr, 0, b, yr + 0.035, 0.03, T.edge, null, { skip: 'bs' });
      quad(m, P(a, yr + 0.035, e), P(b, yr + 0.035, e), P(b, y1, e), P(a, y1, e), upCol, upper);
      quad(m, P(a, o.fy + 0.002, e + 0.004), P(b, o.fy + 0.002, e + 0.004), P(b, y0, e + 0.004), P(a, y0, e + 0.004), T.dark);
    }
    var cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, hw = (r.x1 - r.x0) / 2, hl = (r.z1 - r.z0) / 2;
    [[[cx, r.z0], [0, -1], hw], [[cx, r.z1], [0, 1], hw], [[r.x0, cz], [-1, 0], hl], [[r.x1, cz], [1, 0], hl]].forEach(function (w) {
      var P = atWall({ at: w[0], face: w[1] }), cuts = [], at = -w[2] + 0.012, end = w[2] - 0.012;
      if (w[1][0]) {
        var inb = o.door && Math.abs(w[0][0] - (r.side < 0 ? r.x1 : r.x0)) < 1e-6;
        /* u runs to the right of whoever faces the wall: at a starboard
         * wall that is aft. */
        var uOf = function (z) { return -w[1][0] * (z - cz); };
        if (inb) cuts.push([uOf(o.door.zc) - 0.62, uOf(o.door.zc) + 0.62]);
        (o.panes || []).forEach(function (pn) { if (Math.abs(pn.x - w[0][0]) < 0.05) cuts.push([Math.min(uOf(pn.z0), uOf(pn.z1)) - 0.06, Math.max(uOf(pn.z0), uOf(pn.z1)) + 0.06]); });
      }
      cuts.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (c) { run(P, at, Math.min(end, c[0])); at = Math.max(at, c[1]); });
      run(P, at, end);
    });
    quad(m, [r.x0 + 0.1, o.fy + 0.003, r.z0 + 0.1], [r.x1 - 0.1, o.fy + 0.003, r.z0 + 0.1], [r.x1 - 0.1, o.fy + 0.003, r.z1 - 0.1], [r.x0 + 0.1, o.fy + 0.003, r.z1 - 0.1], T.rubber, 'rubber');
  }

  /* THE TURRET'S SEAT AND ITS SIGHT, on a turntable under the dome: the
   * seat faces forward and the sight comes down in front of it on a post,
   * a scope between two grips. Where the old ones stood. */
  function turret(m, pal, o) {
    var it = o.it, fy = o.fy, T = tones(pal), R = ROLE.gunner;
    /* Laid out from an imagined wall 0.85 m ahead of the seat. */
    var DW = 0.85, P = atWall({ at: [it.x, it.z + DW], face: [0, 1] });
    drum(m, P, 0, DW - 0.10, fy + 0.004, fy + 0.03, 0.62, T.hazard, null, T.panel, 'panel');
    chair(m, P, T, fy + 0.028, DW);
    /* The post, its foot, the arm. */
    box(m, P, -0.09, fy + 0.03, DW - 0.64, 0.09, fy + 0.10, DW - 0.44, T.shell, 'panel', { skip: 'u' });
    box(m, P, -0.045, fy + 0.10, DW - 0.59, 0.045, fy + 0.96, DW - 0.50, T.rail, 'panel', { skip: 'tu' });
    /* The housing: hooded, its scope facing you. */
    box(m, P, -0.21, fy + 0.96, DW - 0.62, 0.21, fy + 1.27, DW - 0.40, T.shell, 'panel');
    quad(m, P(-0.18, fy + 1.03, DW - 0.396), P(0.18, fy + 1.03, DW - 0.396), P(0.18, fy + 1.25, DW - 0.396), P(-0.18, fy + 1.25, DW - 0.396), R.ink, 'sight');
    quad(m, P(-0.18, fy + 0.975, DW - 0.396), P(0.18, fy + 0.975, DW - 0.396), P(0.18, fy + 1.018, DW - 0.396), P(-0.18, fy + 1.018, DW - 0.396), R.two, 'keys');
    box(m, P, -0.225, fy + 1.27, DW - 0.62, 0.225, fy + 1.295, DW - 0.31, T.edge, 'panel');
    [-1, 1].forEach(function (s) {
      quad(m, P(s * 0.217, fy + 0.98, DW - 0.40), P(s * 0.217, fy + 1.27, DW - 0.40), P(s * 0.217, fy + 1.27, DW - 0.32), P(s * 0.217, fy + 1.20, DW - 0.34), T.edge);
      /* A grip each side, a red trigger guard on it. */
      box(m, P, s * 0.255 - 0.04, fy + 1.04, DW - 0.50, s * 0.255 + 0.04, fy + 1.075, DW - 0.44, T.rail, 'panel');
      box(m, P, s * 0.275 - 0.024, fy + 0.89, DW - 0.49, s * 0.275 + 0.024, fy + 1.04, DW - 0.44, T.pad, 'pad');
      box(m, P, s * 0.275 - 0.012, fy + 1.0, DW - 0.44, s * 0.275 + 0.012, fy + 1.03, DW - 0.422, '#c8382c', null, { skip: 'b' });
    });
  }

  /* THE TURRET'S ROOM: what feeds the gun, in shallow cabinets down the
   * outboard wall (a hand deep, so there is nothing to walk into), and on
   * the forward wall, in front of whoever is in the seat, its state. */
  function turretRoom(m, pal, o) {
    var r = o.r, fy = o.fy, T = tones(pal), R = ROLE.gunner, hl = (r.z1 - r.z0) / 2, i;
    var s = r.side < 0 ? -1 : 1, P = atWall({ at: [s > 0 ? r.x1 : r.x0, (r.z0 + r.z1) / 2], face: [s, 0] });
    var n = Math.max(1, Math.floor((2 * hl - 0.3) / 0.62)), w = (2 * hl - 0.3) / n;
    for (i = 0; i < n; i++) {
      var a = -hl + 0.15 + i * w + 0.015, b = a + w - 0.03;
      box(m, P, a, fy + 0.12, 0, b, fy + 1.62, 0.13, T.shell, 'panel', { skip: 'bu' });
      quad(m, P(a + 0.04, fy + 0.17, 0.134), P(b - 0.04, fy + 0.17, 0.134), P(b - 0.04, fy + 0.62, 0.134), P(a + 0.04, fy + 0.62, 0.134), T.panel, 'grille');
      quad(m, P(a + 0.04, fy + 0.68, 0.134), P(b - 0.04, fy + 0.68, 0.134), P(b - 0.04, fy + 1.30, 0.134), P(a + 0.04, fy + 1.30, 0.134), T.panel, 'panel');
      box(m, P, a + 0.07, fy + 0.86, 0.13, a + 0.095, fy + 1.12, 0.165, T.edge, null, { skip: 'b' });
      quad(m, P(a + 0.04, fy + 1.36, 0.134), P(b - 0.04, fy + 1.36, 0.134), P(b - 0.04, fy + 1.56, 0.134), P(a + 0.04, fy + 1.56, 0.134), R.two, i % 2 ? 'keys' : 'dials');
      /* A band of the ship's hazard colour at knee height: live gear. */
      quad(m, P(a, fy + 0.635, 0.135), P(b, fy + 0.635, 0.135), P(b, fy + 0.665, 0.135), P(a, fy + 0.665, 0.135), T.hazard);
    }
    /* The conduits they feed, up the wall to the mount. */
    [-0.10, 0.0, 0.10].forEach(function (u) { box(m, P, u - 0.03, fy + 1.62, 0.02, u + 0.03, o.top, 0.08, T.rail, 'panel', { skip: 'btu' }); });
    var it = o.it, Q = atWall({ at: [it.x, r.z1], face: [0, 1] }), h = Math.min(0.42, it.x - r.x0 - 0.1, r.x1 - it.x - 0.1);
    if (h > 0.25) {
      box(m, Q, -h - 0.02, fy + 1.16, 0.012, h + 0.02, fy + 1.80, 0.05, T.shell, 'panel', { skip: 'b' });
      quad(m, Q(-h, fy + 1.34, 0.054), Q(h * 0.15, fy + 1.34, 0.054), Q(h * 0.15, fy + 1.78, 0.054), Q(-h, fy + 1.78, 0.054), R.ink, 'scope');
      quad(m, Q(h * 0.2, fy + 1.34, 0.054), Q(h, fy + 1.34, 0.054), Q(h, fy + 1.78, 0.054), Q(h * 0.2, fy + 1.78, 0.054), R.two, 'table');
      quad(m, Q(-h, fy + 1.18, 0.054), Q(h, fy + 1.18, 0.054), Q(h, fy + 1.31, 0.054), Q(-h, fy + 1.31, 0.054), R.two, 'dials');
    }
  }

  /* THE SCIENCE STATION: a wide desk across the aft wall with a kneehole,
   * the ground on the big screen, and the instruments round it; over it a
   * shelf of the sets that feed them. THE FLEET ROOM's desk (2026-12-24) is
   * the same joinery with its own glass in it: the plot in the middle, your
   * ships listed either side, and on the wall the plot again for whoever is
   * standing. `S` is what is on each screen. */
  var DESK = {
    science: { big: 'terrain', upA: 'scope', loA: 'dials', upB: 'spectrum', loB: 'plot', shelf: 'spectrum', wall: 'terrain', wallLow: 'table' },
    fleet: { big: 'scope', upA: 'table', loA: 'keys', upB: 'table', loB: 'dials', shelf: 'table', wall: 'scope', wallLow: 'table' }
  };
  function science(m, pal, o) { desk(m, pal, o, ROLE.science, DESK.science); }
  function fleet(m, pal, o) { desk(m, pal, o, ROLE.fleet, DESK.fleet); }
  function desk(m, pal, o, R, S) {
    var r = o.r, fy = o.fy, T = tones(pal), W = o.hw * 2, H = o.hw, D = o.depth;
    var P = atWall({ at: [o.it.x, r.z0], face: [0, -1] });
    var dy = fy + 0.76, ty = fy + 1.44, d1 = 0.10, dF = D - 0.17;
    /* Two pedestals, a drawer front and a grille on each. */
    [-1, 1].forEach(function (s) {
      var a = s < 0 ? -H : H - 0.36, b = a + 0.36;
      box(m, P, a + 0.02, fy + 0.002, 0, b - 0.02, fy + 0.08, D - 0.06, T.dark, null, { skip: 'btu' });
      box(m, P, a, fy + 0.08, 0, b, dy - 0.05, D - 0.02, T.shell, 'panel', { skip: 'bt' });
      quad(m, P(a + 0.03, fy + 0.40, D - 0.014), P(b - 0.03, fy + 0.40, D - 0.014), P(b - 0.03, dy - 0.08, D - 0.014), P(a + 0.03, dy - 0.08, D - 0.014), T.panel, 'panel');
      quad(m, P(a + 0.03, fy + 0.11, D - 0.014), P(b - 0.03, fy + 0.11, D - 0.014), P(b - 0.03, fy + 0.37, D - 0.014), P(a + 0.03, fy + 0.37, D - 0.014), T.panel, 'grille');
      box(m, P, (a + b) / 2 - 0.06, dy - 0.15, D - 0.02, (a + b) / 2 + 0.06, dy - 0.135, D + 0.006, T.edge, null, { skip: 'b' });
    });
    quad(m, P(-H + 0.36, fy, 0.05), P(H - 0.36, fy, 0.05), P(H - 0.36, dy - 0.05, 0.05), P(-H + 0.36, dy - 0.05, 0.05), T.dark, 'grille');
    /* The top, keys on the flat of it, and the light under its lip. */
    box(m, P, -H - 0.01, dy - 0.05, 0, H + 0.01, dy, D + 0.015, T.edge, 'panel', { skip: 'b' });
    quad(m, P(-H + 0.36, dy - 0.054, D - 0.05), P(H - 0.36, dy - 0.054, D - 0.05), P(H - 0.36, dy - 0.054, D - 0.02), P(-H + 0.36, dy - 0.054, D - 0.02), T.trim);
    function deskPad(u0, u1, d0, d2, col, mat) {
      box(m, P, u0, dy, d0, u1, dy + 0.012, d2, T.dark, null, { top: [col, mat], skip: 'bu' });
    }
    deskPad(-0.27, 0.27, D - 0.14, D - 0.02, R.ink, 'keys');
    if (H > 0.8) { deskPad(-H + 0.08, -0.33, D - 0.14, D - 0.02, R.two, 'keys'); deskPad(0.33, H - 0.08, D - 0.14, D - 0.02, T.rubber, 'rubber'); }
    /* The face, raked back. */
    var F = face(m, P, W, dF, dy, d1, ty);
    F.patch(0, 1, 0, 1, 0, T.shell, 'panel');
    var b0 = 0.10, t0 = 0.93, wide = 0.56 * Math.min(1, 1.7 / W);
    var a0 = 0.5 - wide / 2, a1 = 0.5 + wide / 2;
    F.block(a0, a1, b0, t0, 0.018, R.ink, S.big, T.dark);
    F.block(0.03, a0 - 0.02, 0.50, t0, 0.014, R.two, S.upA, T.dark);
    F.block(0.03, a0 - 0.02, b0, 0.46, 0.009, R.two, S.loA, T.dark);
    F.block(a1 + 0.02, 0.97, 0.50, t0, 0.014, R.ink, S.upB, T.dark);
    F.block(a1 + 0.02, 0.97, b0, 0.46, 0.014, R.ink, S.loB, T.dark);
    [-1, 1].forEach(function (k) {
      var a = k * W / 2, b = k * (H + 0.03);
      [a, b].forEach(function (u) { quad(m, P(u, dy, 0), P(u, dy, dF + 0.04), P(u, ty + 0.02, d1 + 0.05), P(u, ty + 0.02, 0), T.shell, 'panel'); });
      quad(m, P(Math.min(a, b), dy, dF + 0.04), P(Math.max(a, b), dy, dF + 0.04), P(Math.max(a, b), ty + 0.02, d1 + 0.05), P(Math.min(a, b), ty + 0.02, d1 + 0.05), T.edge);
    });
    /* The shelf over it: hood, lamp, and three sets behind their grilles. */
    box(m, P, -H - 0.03, ty + 0.02, 0, H + 0.03, ty + 0.06, 0.26, T.shell, 'panel', { skip: 'b' });
    quad(m, P(-H + 0.1, ty + 0.017, 0.16), P(H - 0.1, ty + 0.017, 0.16), P(H - 0.1, ty + 0.017, 0.20), P(-H + 0.1, ty + 0.017, 0.20), T.light);
    var sy0 = ty + 0.06, sy1 = Math.min(o.top - 0.14, ty + 0.40), n = 3, sw = (W + 0.06) / n;
    if (sy1 - sy0 > 0.14) for (var i = 0; i < n; i++) {
      var ua = -H - 0.03 + i * sw + 0.008, ub = ua + sw - 0.016;
      box(m, P, ua, sy0, 0, ub, sy1, 0.21, T.panel, 'panel', { skip: 'bu' });
      quad(m, P(ua + 0.03, sy0 + 0.03, 0.214), P(ub - 0.03, sy0 + 0.03, 0.214), P(ub - 0.03, sy0 + 0.03 + (sy1 - sy0) * 0.42, 0.214), P(ua + 0.03, sy0 + 0.03 + (sy1 - sy0) * 0.42, 0.214), i === 1 ? R.two : T.panel, i === 1 ? 'dials' : 'grille');
      quad(m, P(ua + 0.03, sy1 - 0.09, 0.214), P(ub - 0.03, sy1 - 0.09, 0.214), P(ub - 0.03, sy1 - 0.03, 0.214), P(ua + 0.03, sy1 - 0.03, 0.214), R.ink, i === 1 ? S.shelf : 'keys');
    }
    /* The seat. */
    chair(m, P, T, fy, r.z0 !== undefined ? o.it.z - r.z0 : D + 0.34);
    /* On the wall across from the door, clear of the seat: a chart of the
     * world below, for whoever is standing. */
    var s = r.side < 0 ? -1 : 1, Q = atWall({ at: [s > 0 ? r.x1 : r.x0, (r.z0 + r.z1) / 2 + 0.35], face: [s, 0] });
    var cw = Math.min(0.55, (r.z1 - r.z0) / 2 - 0.5);
    if (cw > 0.25) {
      box(m, Q, -cw, fy + 1.12, 0.012, cw, fy + 1.86, 0.04, T.dark, null, { skip: 'b', front: [R.ink, S.wall] });
      box(m, Q, -cw, fy + 1.04, 0.012, cw, fy + 1.09, 0.05, T.dark, null, { skip: 'b', front: [R.two, S.wallLow] });
    }
  }

  /* THE FLEET CONSOLE IN A COCKPIT'S WALL (shipdeck.js FLEET_WALL), where
   * there is no space for a room: a cabinet beside the pilot's seat, low
   * enough to be under the side glass, its face sloped up to whoever is
   * sitting or standing over it. */
  function fleetWall(m, pal, o) {
    var T = tones(pal), R = ROLE.fleet, fy = o.fy, H = o.hl, D = o.d, W = H * 2;
    var P = atWall({ at: [o.side * o.sideX, o.z], face: [o.side, 0] });
    var lip = fy + o.top - 0.24, ty = fy + o.top;
    box(m, P, -H + 0.03, fy + 0.002, 0, H - 0.03, fy + 0.08, D - 0.05, T.dark, null, { skip: 'btu' });
    box(m, P, -H, fy + 0.08, 0, H, lip - 0.03, D - 0.01, T.shell, 'panel', { skip: 'bt' });
    quad(m, P(-H + 0.03, fy + 0.12, D - 0.005), P(H - 0.03, fy + 0.12, D - 0.005), P(H - 0.03, fy + 0.26, D - 0.005), P(-H + 0.03, fy + 0.26, D - 0.005), T.panel, 'grille');
    quad(m, P(-H + 0.03, fy + 0.29, D - 0.005), P(H - 0.03, fy + 0.29, D - 0.005), P(H - 0.03, lip - 0.06, D - 0.005), P(-H + 0.03, lip - 0.06, D - 0.005), T.panel, 'panel');
    box(m, P, -H, lip - 0.03, 0, H, lip, D, T.edge, 'panel', { skip: 'b' });
    quad(m, P(-H + 0.05, lip - 0.045, D - 0.004), P(H - 0.05, lip - 0.045, D - 0.004), P(H - 0.05, lip - 0.035, D - 0.004), P(-H + 0.05, lip - 0.035, D - 0.004), T.trim);
    var F = face(m, P, W, D - 0.015, lip, 0.02, ty - 0.012);
    F.patch(0, 1, 0, 1, 0, T.shell, 'panel');
    F.block(0.05, 0.56, 0.26, 0.93, 0.008, R.ink, 'scope', T.dark);
    F.block(0.60, 0.95, 0.26, 0.93, 0.008, R.two, 'table', T.dark);
    F.block(0.05, 0.95, 0.05, 0.21, 0.006, R.ink, 'keys', T.dark);
    [-1, 1].forEach(function (k) { tri(m, P(k * H, lip, 0), P(k * H, lip, D - 0.015), P(k * H, ty - 0.012, 0.02), T.shell, 'panel'); });
  }

  var api = { MAT: MAT, ROLE: ROLE, mesh: mesh, station: station, bridge: bridge, lining: lining, turret: turret, turretRoom: turretRoom, science: science, fleet: fleet, fleetWall: fleetWall };
  global.ConsoleKit = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
