/* berthworks.js - what stands round a berth, by what the station does
 * (2027-01-02).
 *
 * A berth's stand was the same plate, kerb and four masts at every station,
 * in the middle of whatever hall the model has round it. Astra asked for the
 * place a ship lands in to be built for the kind of station it is, and to be
 * the same place when you get up from the helm and walk out into it. So each
 * kind has its works:
 *
 *   spine      freight: stacks of containers, a crane on legs, a conveyor
 *   ring       passengers: glazed waiting halls, planters, gate towers
 *   cradle     refits: scaffold, arms, engine bells on stands
 *   refinery   process: tanks, columns, pipe racks, a flare
 *   yard       building: ribs of half-built hulls, plate, jib cranes
 *   skimmer    gas: pressure vessels in racks, compressors, intakes
 *   fab        chips: sealed white halls, lit from inside, gas and carts
 *
 * ONE SET OF BOXES, EVERY VIEW. render.js puts them in the station's own
 * frame and draws them with the stand, so the seat, the chase camera, the
 * cutaway and a walker on the plate all see this. Nothing here is walkable:
 * it is all outside the stand's kerb, which is where a walker stops.
 *
 * NOTHING IS PUT WHERE IT DOES NOT FIT. `build` is given `clear(box)` by the
 * renderer (the station's walls, its moving doors, every way a ship is taken
 * through, and the next stand) and `floorAt`, and each piece takes the first
 * place out from the kerb that is clear or is left out. A bay with no room
 * has no works, which is what it had.
 *
 * Metres, from the middle of the stand: a along the nose, b across, c up from
 * the plate. Pure: no draws; what goes where is turned by the berth's number. */
(function (global) {
  'use strict';
  var SLOTS = [-46, -23, 0, 23, 46];      // m along the stand: the middles of the pieces down each side
  var ENDS = [-36, -12, 12, 36];           // m across it: the same, past its nose and its tail
  var OUT = [0, 8, 16, 26, 40, 54];       // m further out from the first place, tried in turn
  var FIRST = 9.5;                         // m from the kerb to a piece's near edge: a hull turning on the stand sweeps past the kerb
  var LEG_MAX = 64;                        // m: the most a piece's legs go down for a floor

  function kindOf(model) {
    var m = /^(spine|ring|cradle|refinery|yard|skimmer|fab)-/.exec(model || '');
    return m ? m[1] : null;
  }
  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16), o = 0;
    [16, 8, 0].forEach(function (s) { o |= Math.min(255, Math.round(((n >> s) & 255) * k)) << s; });
    return '#' + ((1 << 24) | o).toString(16).slice(1);
  }

  /* A piece being made: its own little frame, x along the stand, y out from
   * it, z up from its footing. Solid colours are self-lit and shaded by face,
   * for the reason the stand's are (render.js berthDressing): the lamp
   * indoors is at the eye, and at this range it reaches nothing. */
  function Piece(w, d, h) {
    var p = { w: w, d: d, h: h, v: [], f: [], c: [] };
    function face(a, b, c, e, col) { p.f.push([a, b, c], [a, c, e]); p.c.push(col, col); }
    p.box = function (x0, y0, z0, x1, y1, z1, col, lit) {
      var n = p.v.length, i;
      for (i = 0; i < 8; i++) p.v.push([i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]);
      function k(s) { return '!' + (lit ? col : shade(col, s)); }
      face(n + 4, n + 5, n + 7, n + 6, k(1)); face(n, n + 1, n + 3, n + 2, k(0.42));
      face(n, n + 1, n + 5, n + 4, k(0.8)); face(n + 2, n + 3, n + 7, n + 6, k(0.55));
      face(n, n + 2, n + 6, n + 4, k(0.66)); face(n + 1, n + 3, n + 7, n + 5, k(0.66));
    };
    /* A round thing, standing ('z') or lying along x ('x'). */
    p.drum = function (x, y, z, r, len, axis, col, r2) {
      var N = 10, n = p.v.length, i, a, q = [], e = [];
      for (i = 0; i < N; i++) {
        a = (i + 0.5) / N * Math.PI * 2;
        var s = Math.sin(a), c = Math.cos(a), R = r2 === undefined ? r : r2;
        p.v.push(axis === 'z' ? [x + c * r, y + s * r, z] : [x, y + c * r, z + s * r], axis === 'z' ? [x + c * R, y + s * R, z + len] : [x + len, y + c * R, z + s * R]);
        q.push(n + i * 2); e.push(n + i * 2 + 1);
      }
      for (i = 0; i < N; i++) {
        a = (i + 1) / N * Math.PI * 2;
        var lit = axis === 'z' ? 0.62 - 0.2 * Math.sin(a) : 0.68 + 0.3 * Math.sin(a);
        face(q[i], q[(i + 1) % N], e[(i + 1) % N], e[i], '!' + shade(col, lit));
      }
      for (i = 1; i + 1 < N; i++) { p.f.push([q[0], q[i], q[i + 1]], [e[0], e[i], e[i + 1]]); p.c.push('!' + shade(col, 0.5), '!' + shade(col, axis === 'z' ? 1 : 0.6)); }
    };
    return p;
  }
  function deck(p, col) { p.box(-p.w / 2, 0, -0.5, p.w / 2, p.d, 0, col || '#3c424a'); p.box(-p.w / 2, 0, 0, p.w / 2, 0.25, 0.3, '#b8962c'); }
  function rail(p, x0, y, x1, z, col) { p.box(x0, y, z + 1, x1, y + 0.08, z + 1.08, col); for (var x = x0; x <= x1 + 0.01; x += (x1 - x0) / 4) p.box(x - 0.04, y, z, x + 0.04, y + 0.08, z + 1.08, col); }
  function pick(list, n) { return list[((n % list.length) + list.length) % list.length]; }

  var BOXCOL = ['#7a3a2c', '#2f5a66', '#6a6a34', '#3d4c74', '#8a6a2c', '#50565c', '#3a5f48'];
  var SETS = {
    spine: [
      function stacks(n) {
        var p = Piece(19, 12, 12); deck(p);
        for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
          var up = 1 + (n * 7 + i * 5 + j * 3) % 4;
          for (var k = 0; k < up; k++) {
            var x = -9 + i * 6.2, y = 1 + j * 3.6, c = pick(BOXCOL, n * 3 + i * 2 + j * 5 + k * 3);
            p.box(x, y, k * 2.7, x + 5.8, y + 2.5, k * 2.7 + 2.6, c);
            for (var r = 0.5; r < 5.6; r += 0.9) p.box(x + r, y - 0.06, k * 2.7 + 0.2, x + r + 0.3, y, k * 2.7 + 2.4, shade(c, 0.7));
          }
        }
        return p;
      },
      function crane(n) {
        var p = Piece(20, 12, 24); deck(p);
        [-9, 8.2].forEach(function (x) { [0.8, 10.4].forEach(function (y) { p.box(x, y, 0, x + 0.8, y + 0.8, 20, '#c98a1e'); }); p.box(x, 0.8, 9, x + 0.8, 11.2, 9.7, '#c98a1e'); p.box(x, 0.8, 20, x + 0.8, 11.2, 21, '#c98a1e'); });
        p.box(-10, 4.6, 21, 10, 5.5, 22.2, '#d89a28'); p.box(-10, 6.8, 21, 10, 7.7, 22.2, '#d89a28');
        var t = -5 + (n * 3) % 9; p.box(t - 1.4, 4.4, 22.2, t + 1.4, 7.9, 23.6, '#4a5058'); p.box(t + 1.4, 5, 19, t + 3, 7, 21, '#8fb8c8');
        [-1, 1].forEach(function (s) { p.box(t + s * 1.1 - 0.05, 6.1, 11.6, t + s * 1.1 + 0.05, 6.2, 21, '#1b1d1f'); });
        p.box(t - 2.9, 4.9, 9, t + 2.9, 7.4, 11.6, pick(BOXCOL, n)); p.box(-6, 2.4, 0, 0, 4.9, 2.6, pick(BOXCOL, n + 2)); p.box(1, 2.4, 0, 7, 4.9, 2.6, pick(BOXCOL, n + 4));
        [-9.4, 9.4].forEach(function (x) { p.box(x - 0.25, 5.9, 22.2, x + 0.25, 6.4, 22.7, '#ff6a3a', true); });
        return p;
      },
      function conveyor(n) {
        var p = Piece(21, 9, 11); deck(p);
        p.box(-10.5, 1.4, 3.2, 10.5, 3.6, 3.7, '#23262b'); p.box(-10.5, 1.3, 3.1, 10.5, 1.4, 3.9, '#d9a521', true);
        for (var x = -9.5; x < 10; x += 4.7) p.box(x, 1.8, 0, x + 0.4, 3.2, 3.2, '#4d555e');
        for (var i = 0; i < 6; i++) { var bx = -9.4 + i * 3.3 + (n * i) % 2; p.box(bx, 1.7, 3.7, bx + 1.5, 3.2, 4.7 + (i * n) % 2 * 0.5, pick(['#8a6a44', '#6c7a5a', '#7a4a3a'], i + n)); }
        p.box(-10, 5, 0, 2, 8.6, 6.5, '#4a5560'); for (i = 0; i < 4; i++) p.box(-9.2 + i * 2.9, 4.94, 3.4, -7.2 + i * 2.9, 5, 5.4, (i + n) % 4 ? '#ffdca0' : '#20262c', true);
        p.box(4, 5, 0, 9.5, 8.6, 3, '#6a4a2c');
        return p;
      }
    ],
    ring: [
      function hall(n) {
        var p = Piece(21, 12, 13); deck(p, '#50565e');
        p.box(-10, 3, 0, 10, 11.6, 0.4, '#8a9098');
        for (var s = 0; s < 2; s++) {
          var z = 0.4 + s * 5.2;
          p.box(-9.6, 3.6, z, 9.6, 11, z + 4.4, '#47525c'); p.box(-10.2, 2.6, z + 4.4, 10.2, 11.6, z + 5, '#c4cad0');
          for (var i = 0; i < 9; i++) p.box(-9.2 + i * 2.07, 3.5, z + 0.5, -7.4 + i * 2.07, 3.6, z + 4, (i * 5 + n + s) % 6 ? '#ffe2b0' : '#2b3a46', true);
          p.box(-10.2, 2.52, z + 4.55, 10.2, 2.6, z + 4.8, '#8fd8ff', true);
        }
        return p;
      },
      function gate(n) {
        var p = Piece(14, 10, 19); deck(p, '#50565e');
        p.box(-1.6, 4, 0, 1.6, 7, 17, '#aeb5bc'); p.box(-3.4, 3.4, 11, 3.4, 4, 16.4, '#101820'); p.box(-3, 3.3, 11.4, 3, 3.4, 16, '#2a6f9a', true);
        for (var i = 0; i < 4; i++) p.box(-2.4, 3.2, 12 + i * 1, -2.4 + 2 + (i * 3 + n) % 3, 3.3, 12.5 + i * 1, '#dff4ff', true);
        p.box(-1.7, 3.9, 17, 1.7, 7.1, 17.5, '#8fd8ff', true);
        [-5, 5].forEach(function (x) { p.box(x - 1.6, 3, 0, x + 1.6, 6.2, 1, '#8b6f4e'); for (var k = 0; k < 5; k++) p.box(x - 1.3 + k * 0.5, 3.4 + (k * 7 + n) % 3 * 0.7, 1, x - 0.5 + k * 0.5, 4.4 + (k * 7 + n) % 3 * 0.7, 2.4 + (k * 5 + n) % 4 * 0.8, pick(['#3f6b3a', '#4f7a3a', '#5a7b32'], k)); });
        return p;
      },
      function canopy(n) {
        var p = Piece(20, 9, 8); deck(p, '#50565e');
        for (var x = -9; x < 9.5; x += 6) p.box(x - 0.2, 4.2, 0, x + 0.2, 4.6, 6, '#c4cad0');
        p.box(-10, 1, 6, 10, 8.4, 6.5, '#d5dade'); p.box(-9.6, 1.4, 5.9, 9.6, 1.8, 6, '#fff1d6', true); p.box(-9.6, 7.4, 5.9, 9.6, 7.8, 6, '#fff1d6', true);
        for (var i = 0; i < 4; i++) { p.box(-9 + i * 5, 5, 0.4, -5.6 + i * 5, 6, 0.8, '#5a2f3a'); p.box(-9 + i * 5, 6, 0.4, -5.6 + i * 5, 6.3, 1.7, '#6a3a46'); }
        for (i = 0; i < 3; i++) p.box(-7 + i * 5 + n % 2, 2.4, 0, -6 + i * 5 + n % 2, 3, 1.7, pick(['#c8a85a', '#34506a', '#8a3a4a'], i + n));
        return p;
      }
    ],
    cradle: [
      function scaffold(n) {
        var p = Piece(20, 9, 20), i, z; deck(p);
        for (i = 0; i < 5; i++) [1.2, 6.6].forEach(function (y) { p.box(-9.5 + i * 4.7, y, 0, -9.2 + i * 4.7, y + 0.3, 19, '#a9762c'); });
        for (z = 4.5; z < 19; z += 4.7) { p.box(-9.6, 1.2, z, 9.7, 6.9, z + 0.25, '#6a5a3c'); rail(p, -9.5, 1.2, 9.5, z + 0.25, '#d9a521'); }
        for (i = 0; i < 4; i++) { var k = (i * 3 + n) % 3; p.box(-8.8 + i * 4.7, 3, 4.75 + k * 4.7, -6.8 + i * 4.7, 5, 6.2 + k * 4.7, pick(['#8a3a24', '#4a6a7a', '#6e7683'], i + n)); }
        for (i = 0; i < 3; i++) p.box(-8 + i * 7, 1.1, 8.9 + i * 4, -6.4 + i * 7, 1.2, 9.2 + i * 4, '#fff0c8', true);
        return p;
      },
      function arm(n) {
        var p = Piece(13, 11, 21); deck(p);
        p.drum(0, 5.5, 0, 3.2, 2, 'z', '#4d555e'); p.drum(0, 5.5, 2, 1.8, 2.4, 'z', '#e08a2c');
        p.box(-0.9, 4.7, 4, 0.9, 6.3, 14, '#e08a2c'); p.box(-1.5, 4.2, 13.4, 1.5, 6.8, 16.2, '#4d555e');
        p.box(-0.7, 0.6, 14.3, 0.7, 5.5, 15.5, '#e08a2c'); p.box(-0.5, 0.2, 10.5, 0.5, 1.2, 15, '#8a949e'); p.box(-0.25, 0.4, 9.9, 0.25, 0.9, 10.5, n % 2 ? '#bfe8ff' : '#ffb43f', true);
        p.box(-5.6, 7, 0, -2.6, 10, 2.6, '#8a3a24'); p.box(3, 7.4, 0, 5.8, 10, 1.6, '#3a5a7a');
        return p;
      },
      function bells(n) {
        var p = Piece(19, 11, 11); deck(p);
        [-5.4, 5.2].forEach(function (x, i) {
          p.box(x - 3, 2.4, 0, x + 3, 8.6, 1, '#b8962c'); p.drum(x, 5.5, 1, 2.9, 4.4, 'z', i === n % 2 ? '#7a6a58' : '#6e7683', 1.3); p.drum(x, 5.5, 5.4, 1.3, 2.6, 'z', '#8a949e'); p.box(x - 1.9, 3.6, 8, x + 1.9, 7.4, 8.8, '#4d555e');
        });
        p.box(-9, 1, 0, -8.6, 10, 10.4, '#a9762c'); p.box(8.6, 1, 0, 9, 10, 10.4, '#a9762c'); p.box(-9, 5.2, 10.4, 9, 5.8, 11, '#d89a28');
        return p;
      }
    ],
    refinery: [
      function tanks(n) {
        var p = Piece(20, 12, 17); deck(p);
        [-6.3, 0.2, 6.6].forEach(function (x, i) {
          var h = 9 + (i * 3 + n * 2) % 5; p.drum(x, 6, 0.6, 2.9, h, 'z', '#8f968f'); p.drum(x, 6, 0.6 + h, 2.9, 1.4, 'z', '#a5aca5', 1);
          p.drum(x, 6, 0.6 + h * 0.62, 2.98, 0.7, 'z', i % 2 ? '#c8642c' : '#d9a521');
          p.box(x + 0.9, 2.9, 0, x + 1.5, 3.1, h + 1, '#5a6070');
        });
        p.drum(-9.6, 1.5, 2.2, 0.35, 19.2, 'x', '#b5541f'); p.drum(-9.6, 1.5, 3.3, 0.25, 19.2, 'x', '#3c6a78');
        return p;
      },
      function columns(n) {
        var p = Piece(15, 11, 29); deck(p);
        p.drum(-4, 5.6, 0, 1.7, 25, 'z', '#9aa09a'); p.drum(1.2, 5.6, 0, 1.2, 19, 'z', '#8a7a64'); p.drum(5.2, 6, 0, 1.5, 12, 'z', '#8f968f');
        for (var z = 5; z < 25; z += 5) { p.box(-6.4, 3, z, -1.6, 8.2, z + 0.25, '#5a6070'); rail(p, -6.3, 3, -1.7, z + 0.25, '#d9a521'); p.box(-4.2, 2.9, z + 1.6, -3.8, 3, z + 2, '#fff0c8', true); }
        p.box(-4, 5.3, 20, 1.4, 5.9, 20.6, '#b5541f'); p.box(0.9, 5.3, 19, 1.5, 5.9, 20.6, '#b5541f'); p.box(1.2, 5.6, 9, 5.4, 6.1, 9.5, '#3c6a78');
        p.drum(-4, 5.6, 25, 0.5, 2.4, 'z', '#5a6070'); p.drum(-4, 5.6, 27.4, 0.7, 1.5, 'z', n % 2 ? '#ffb43f' : '#ff7a2a', 0.1);
        return p;
      },
      function pipes(n) {
        var p = Piece(22, 9, 13), i; deck(p);
        for (i = 0; i < 4; i++) { var x = -10 + i * 6.5; p.box(x, 1.4, 0, x + 0.5, 1.9, 12, '#6e7683'); p.box(x, 7, 0, x + 0.5, 7.5, 12, '#6e7683'); [4, 7.6, 11.4].forEach(function (z) { p.box(x, 1.4, z, x + 0.5, 7.5, z + 0.4, '#6e7683'); }); }
        [4.9, 8.5, 12.2].forEach(function (z, j) { for (i = 0; i < 4; i++) p.drum(-11, 2.3 + i * 1.3, z, 0.3 + ((i + j + n) % 3) * 0.13, 22, 'x', pick(['#b5541f', '#3c6a78', '#8f968f', '#d9a521'], i + j + n)); });
        p.box(-6, 2.6, 0, -2, 6, 2.6, '#4a5560'); p.drum(2, 4.3, 1.6, 1.3, 5, 'x', '#c8642c'); p.box(3, 3.4, 0, 6, 5.2, 0.6, '#3c424a');
        return p;
      }
    ],
    yard: [
      function ribs(n) {
        var p = Piece(22, 13, 16), i; deck(p);
        for (i = 0; i < 7; i++) {
          var x = -10.4 + i * 3.3, h = 13 - Math.abs(i - 3) * 1.1;
          p.box(x, 1.4, 1.6, x + 0.5, 2.2, h, '#7f8b96'); p.box(x, 10.8, 1.6, x + 0.5, 11.6, h, '#7f8b96'); p.box(x, 1.4, 1, x + 0.5, 11.6, 1.8, '#7f8b96');
          if (i < 3 + n % 3) p.box(x, 1.4, h - 0.7, x + 0.5, 11.6, h, '#7f8b96');
        }
        p.box(-10.6, 6, 0.3, 10.6, 7, 1.1, '#5f6a75'); p.box(-10.4, 1.25, 2, -10.4 + 6.6 + (n % 3) * 3.3, 1.4, 7, '#9aa6b0'); p.box(-10.4, 1.25, 7, -7 + (n % 2) * 3.3, 1.4, 10, '#8b5a36');
        p.box(-3.4 + n % 3 * 3.3, 1, 7, -3 + n % 3 * 3.3, 1.25, 7.4, '#dff4ff', true); p.box(3, 11.6, 9, 3.4, 11.9, 9.4, '#dff4ff', true);
        return p;
      },
      function jib(n) {
        var p = Piece(20, 11, 30), i; deck(p);
        [[-1.4, 4.2], [1, 4.2], [-1.4, 6.6], [1, 6.6]].forEach(function (q) { p.box(q[0], q[1], 0, q[0] + 0.4, q[1] + 0.4, 25, '#d9a521'); });
        for (i = 2; i < 25; i += 3.2) { p.box(-1.4, 4.2, i, 1.4, 4.5, i + 0.3, '#d9a521'); p.box(-1.4, 6.7, i, 1.4, 7, i + 0.3, '#d9a521'); }
        p.box(-2, 3.8, 25, 2, 7.4, 27.4, '#4d555e'); p.box(0.6, 3.7, 25.4, 2, 3.8, 27, '#bfe8ff', true);
        var s = n % 2 ? 1 : -1; p.box(Math.min(0, s * 10), 5.2, 27.4, Math.max(0, s * 10), 6, 28.4, '#d9a521'); p.box(Math.min(0, -s * 5), 5, 27.4, Math.max(0, -s * 5), 6.2, 28.2, '#d9a521'); p.box(-s * 4.4 - 1, 4.6, 25.4, -s * 4.4 + 1, 6.6, 27.4, '#5a6070');
        p.box(s * 8 - 0.05, 5.5, 13, s * 8 + 0.05, 5.6, 27.4, '#1b1d1f'); p.box(s * 8 - 1.8, 4.6, 12.6, s * 8 + 1.8, 6.6, 13, '#9aa6b0'); p.box(-0.2, 5.4, 28.4, 0.2, 5.8, 29, '#ff6a3a', true);
        return p;
      },
      function plate(n) {
        var p = Piece(20, 11, 9), i, j; deck(p);
        for (i = 0; i < 3; i++) for (j = 0; j < 3 + (i + n) % 4; j++) p.box(-9.4 + i * 6.5, 1.6, j * 0.75, -3.6 + i * 6.5, 7.6, j * 0.75 + 0.45, j % 2 ? '#7f8b96' : '#8b5a36');
        for (i = 0; i < 5; i++) p.drum(-9, 9.3, 0.5 + i * 0.9, 0.42, 18, 'x', '#6e7683');
        p.box(-9.6, 8.7, 0, -9.2, 10, 5.6, '#b8962c'); p.box(9, 8.7, 0, 9.4, 10, 5.6, '#b8962c');
        return p;
      }
    ],
    skimmer: [
      function vessels(n) {
        var p = Piece(21, 11, 14), i, j; deck(p);
        for (j = 0; j < 3; j++) for (i = 0; i < 2; i++) if (i + j < 4 - n % 2) p.drum(-9, 3.2 + i * 4.4, 2.4 + j * 4.3, 1.9, 18, 'x', pick(['#a8b4bc', '#6a94a4', '#b8a878'], i + j + n));
        [-7.6, 0, 7.2].forEach(function (x) { for (j = 0; j < 3; j++) p.box(x, 1, 0.2 + j * 4.3, x + 0.6, 10, 0.7 + j * 4.3, '#4d555e'); [0.9, 9.6].forEach(function (y) { p.box(x, y, 0, x + 0.6, y + 0.5, 13, '#4d555e'); }); });
        p.box(-9.1, 2.8, 2, -9.3, 3.6, 2.8, '#5aff9c', true);
        return p;
      },
      function compressor(n) {
        var p = Piece(18, 11, 15); deck(p);
        p.box(-8.4, 2, 0, -1, 9, 5.6, '#4a6470'); p.drum(-4.7, 5.5, 5.6, 2.6, 3.4, 'z', '#8a949e', 1.9);
        for (var i = 0; i < 6; i++) p.box(-7.8 + i * 1.1, 1.9, 1, -7.2 + i * 1.1, 2, 4.6, '#1d262c');
        p.drum(1.4, 5.5, 3.2, 2.5, 6.4, 'x', '#a8b4bc'); p.box(2, 3.6, 0, 7.2, 7.4, 1, '#4d555e'); p.drum(4.6, 5.5, 5.6, 0.6, 7, 'z', '#6a94a4'); p.box(-4.7, 5.1, 11.6, 5.2, 5.9, 12.4, '#6a94a4'); p.drum(-4.7, 5.5, 9, 0.6, 3.4, 'z', '#6a94a4');
        p.box(-3.2, 1.9, 3.2, -1.6, 2, 4.6, n % 2 ? '#5aff9c' : '#ffb43f', true);
        return p;
      },
      function intake(n) {
        var p = Piece(18, 9, 17); deck(p);
        p.drum(0, 2, 8.6, 0.1, 0.1, 'x', '#1d262c');
        /* A scoop's mouth, face on to the stand, its vanes in it. */
        p.box(-7.6, 2, 1, 7.6, 7.6, 2.4, '#6a94a4'); p.box(-7.6, 2, 14, 7.6, 7.6, 15.4, '#6a94a4'); p.box(-7.6, 2, 2.4, -6.2, 7.6, 14, '#6a94a4'); p.box(6.2, 2, 2.4, 7.6, 7.6, 14, '#6a94a4'); p.box(-6.2, 6.8, 2.4, 6.2, 7.4, 14, '#131a1f');
        for (var z = 3.6; z < 13.6; z += 1.7) p.box(-6.2, 3, z, 6.2, 5.6, z + 0.25, '#a8b4bc');
        [-7.6, 7].forEach(function (x) { p.box(x, 1.9, 7.6, x + 0.6, 2, 8.8, n % 2 ? '#bfe8ff' : '#5aff9c', true); });
        return p;
      }
    ],
    fab: [
      function cleanroom(n) {
        var p = Piece(21, 12, 10), i; deck(p, '#7d848a');
        p.box(-10, 2.4, 0, 10, 11, 8, '#d5dade'); p.box(-10.2, 2.2, 8, 10.2, 11.2, 8.6, '#eef1f3');
        p.box(-9.2, 2.3, 2.6, 9.2, 2.4, 6.2, '#ffd75a', true);           // yellow, as the light in a print room is
        for (i = 0; i < 7; i++) p.box(-9.3 + i * 3, 2.2, 2.6, -9 + i * 3, 2.3, 6.2, '#c4cad0');
        for (i = 0; i < 5; i++) p.box(-8 + i * 3.6, 2.25, 2.7, -6.8 + i * 3.6, 2.3, 4 + (i + n) % 3 * 0.5, '#5a5430');
        for (i = 0; i < 4; i++) p.box(-8.6 + i * 4.8, 5, 8.6, -6 + i * 4.8, 8.6, 9.8, '#aeb5bc');
        return p;
      },
      function airlock(n) {
        var p = Piece(13, 10, 9); deck(p, '#7d848a');
        p.box(-5.6, 2.2, 0, 5.6, 9, 6.4, '#d5dade'); p.box(-2.2, 2.1, 0, 2.2, 2.2, 4.6, '#22303a'); p.box(-2.5, 2, 4.6, 2.5, 2.2, 5, '#3ff0ff', true); p.box(-0.06, 2.05, 0, 0.06, 2.1, 4.6, '#aeb5bc');
        [-4.2, 3.4].forEach(function (x) { p.box(x, 2.1, 1.2, x + 0.8, 2.2, 4.4, '#3ff0ff', true); });
        for (var i = 0; i < 3; i++) { var x = -4.6 + i * 3.6; p.box(x, 0.5, 0.2, x + 2.2, 1.7, 0.9, '#eef1f3'); p.box(x + 0.2, 0.6, 0.9, x + 2, 1.6, 1.7, (i + n) % 2 ? '#aeb5bc' : '#5a8a9a'); }
        return p;
      },
      function gas(n) {
        var p = Piece(18, 10, 15), i; deck(p, '#7d848a');
        for (i = 0; i < 4; i++) { p.drum(-6.6 + i * 4.4, 5.4, 0.4, 1.7, 10 + (i + n) % 2 * 2, 'z', '#e4e8eb'); p.drum(-6.6 + i * 4.4, 5.4, 10.4 + (i + n) % 2 * 2, 1.7, 1, 'z', '#eef1f3', 0.6); p.drum(-6.6 + i * 4.4, 5.4, 7.6, 1.76, 0.6, 'z', pick(['#3a8ab0', '#4aa06a', '#b04a4a', '#c8a030'], i)); }
        for (i = 0; i < 3; i++) p.drum(-8.4, 2.6, 1.6 + i * 0.8, 0.2, 16.8, 'x', '#c4cad0');
        return p;
      }
    ]
  };
  /* What goes over the stand from one side to the other, where there is the
   * height for it: a bridge on four legs in the colours of the work. */
  var BRIDGE = {
    spine: ['#d89a28', '#4d555e', '#ffdca0'], ring: ['#c4cad0', '#aeb5bc', '#8fd8ff'], cradle: ['#a9762c', '#6a5a3c', '#fff0c8'], refinery: ['#6e7683', '#b5541f', '#ffb43f'],
    yard: ['#d9a521', '#5f6a75', '#dff4ff'], skimmer: ['#6a94a4', '#4d555e', '#5aff9c'], fab: ['#eef1f3', '#c4cad0', '#ffd75a']
  };

  /* `env`: { halfA, halfB (m, to the outside of the kerb), berth, clear(a0, b0,
   * c0, a1, b1, c1) -> bool, floorAt(a, b) -> metres under the plate or null,
   * skip(side, a) -> bool }. Gives { v, f, c, pieces }, v in the stand's
   * metres. */
  function build(kind, env) {
    var set = SETS[kind], out = { v: [], f: [], c: [], pieces: [] };
    if (!set) return out;
    /* Where a piece's own (x along, y out) is on the stand, for each of its
     * four edges: the two long sides, and the two ends. */
    function side(k) { return { k: k, half: env.halfB, at: function (m, x, y) { return [m + x, k * y]; } }; }
    function end(k) { return { k: k * 2, half: env.halfA, at: function (m, x, y) { return [k * y, m + x]; } }; }
    function add(p, E, m, b0, what) {
      var n = out.v.length, q0 = E.at(m, -p.w / 2, b0), q1 = E.at(m, p.w / 2, b0 + p.d);
      p.v.forEach(function (q) { var w = E.at(m, q[0], b0 + q[1]); out.v.push([w[0], w[1], q[2]]); });
      p.f.forEach(function (t, i) { out.f.push([t[0] + n, t[1] + n, t[2] + n]); out.c.push(p.c[i]); });
      out.pieces.push({ what: what, edge: E.k, out: b0, h: p.h, box: [Math.min(q0[0], q1[0]), Math.min(q0[1], q1[1]), Math.max(q0[0], q1[0]), Math.max(q0[1], q1[1])] });
    }
    /* Legs from under a piece's deck to the floor under each corner. */
    function legs(p, E, m, b0) {
      var ok = true, list = [[-p.w / 2 + 0.6, 0.6], [p.w / 2 - 0.6, 0.6], [-p.w / 2 + 0.6, p.d - 0.6], [p.w / 2 - 0.6, p.d - 0.6]].map(function (q) {
        var w = E.at(m, q[0], b0 + q[1]), g = env.floorAt(w[0], w[1]);
        if (g === null || g > LEG_MAX) ok = false;
        return [q[0], q[1], g];
      });
      if (!ok) return false;
      list.forEach(function (q) { if (q[2] > 0.5) p.box(q[0] - 0.45, q[1] - 0.45, -q[2], q[0] + 0.45, q[1] + 0.45, -0.5, '#454c55'); });
      var low = Math.min.apply(null, list.map(function (q) { return q[2]; }));
      if (low > 9) for (var z = -6; z > -low + 2; z -= 9) { p.box(-p.w / 2 + 0.4, 0.4, z, p.w / 2 - 0.4, 0.8, z + 0.5, '#454c55'); p.box(-p.w / 2 + 0.4, p.d - 0.8, z, p.w / 2 - 0.4, p.d - 0.4, z + 0.5, '#454c55'); }
      return true;
    }
    [side(-1), side(1), end(1), end(-1)].forEach(function (E, si) {
      var last = null, ends = si > 1;
      (ends ? ENDS : SLOTS).forEach(function (sl, i) {
        var m = ends ? sl : sl * env.halfA / 56;
        if (!ends && env.skip && env.skip(E.k, m)) return;
        for (var t = 0; t < set.length; t++) {
          var which = (env.berth + i + si * 2 + t) % set.length;
          if (which === last && t < set.length - 1) continue;
          var p = set[which](env.berth + i * 2 + si);
          for (var o = 0; o < OUT.length; o++) {
            var b0 = E.half + FIRST + OUT[o], q0 = E.at(m, -p.w / 2, b0), q1 = E.at(m, p.w / 2, b0 + p.d);
            var a0 = Math.min(q0[0], q1[0]), a1 = Math.max(q0[0], q1[0]), c0 = Math.min(q0[1], q1[1]), c1 = Math.max(q0[1], q1[1]);
            /* Nor where a piece already stands. */
            if (out.pieces.some(function (q) { return a0 < q.box[2] + 2 && a1 > q.box[0] - 2 && c0 < q.box[3] + 2 && c1 > q.box[1] - 2; })) continue;
            if (!env.clear(a0, c0, -0.6, a1, c1, p.h)) continue;
            if (!legs(p, E, m, b0)) continue;
            add(p, E, m, b0, set[which].name); last = which;
            return;
          }
        }
      });
    });
    /* The bridge: at the first height and place along the stand that is clear
     * over the hull, both its feet too. */
    var col = BRIDGE[kind], half = env.halfB + 7, done = false;
    [-11.5, 11.5, -34, 34].forEach(function (a0) {
      if (done || (env.skip && (env.skip(1, a0) || env.skip(-1, a0)))) return;
      [32, 42, 54].forEach(function (h) {
        if (done || !env.clear(a0 - 1.6, -half - 2, h, a0 + 1.6, half + 2, h + 4) || !env.clear(a0 - 1.6, half, -0.6, a0 + 1.6, half + 1.4, h) || !env.clear(a0 - 1.6, -half - 1.4, -0.6, a0 + 1.6, -half, h)) return;
        var p = Piece(3.2, 2 * half, h + 4), g = [1, -1].map(function (s) { return env.floorAt(a0, s * (half + 0.7)); });
        if (g[0] === null || g[1] === null || g[0] > LEG_MAX || g[1] > LEG_MAX) return;
        [1, -1].forEach(function (s, i) { [-1.5, 0.9].forEach(function (x) { p.box(x, Math.min(s * half, s * (half + 1)), -g[i], x + 0.6, Math.max(s * half, s * (half + 1)), h, col[0]); }); for (var z = 5; z < h; z += 8) p.box(-1.5, Math.min(s * half, s * (half + 1)), z, 1.5, Math.max(s * half, s * (half + 1)), z + 0.5, col[1]); });
        p.box(-1.6, -half - 2, h, -0.9, half + 2, h + 2.6, col[0]); p.box(0.9, -half - 2, h, 1.6, half + 2, h + 2.6, col[0]);
        for (var y = -half; y < half; y += 7) { p.box(-0.9, y, h + 0.6, 0.9, y + 0.5, h + 1.1, col[1]); p.box(-0.5, y + 2.4, h - 0.02, 0.5, y + 5, h + 0.2, col[2], true); }
        if (kind === 'refinery' || kind === 'skimmer') [-1, 1].forEach(function (s) { p.box(s * 0.5 - 0.35, -half - 2, h + 2.6, s * 0.5 + 0.35, half + 2, h + 3.3, col[1]); });
        else if (kind !== 'ring' && kind !== 'fab') { var ty = -half * 0.4 + (env.berth * 9) % half; p.box(-1.9, ty - 2, h + 2.6, 1.9, ty + 2, h + 4, '#4d555e'); }
        add(p, side(1), a0, 0, 'bridge'); done = true;
      });
    });
    return out;
  }

  global.BerthWorks = { kindOf: kindOf, build: build, SETS: SETS };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.BerthWorks;
})(typeof window !== 'undefined' ? window : globalThis);
