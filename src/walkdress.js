/* walkdress.js - what the long walks look like, and the places along them
 * (2027-01-02, stationwalks.js).
 *
 * dressing.js furnishes the rooms every station has. These are the ones only
 * a station with a plan of its own has: its corridors, which look like the
 * work that kind of station does, and the rooms off them. Drawn with
 * dressing.js's own kit and off its streams, one per room, so nothing here
 * moves anything there.
 *
 * NO SIGN HERE IS WRITTEN FOR A PLACE. Each asks the plan which way the thing
 * it names is from where it hangs (StationWalks.arrow), so a deck that is
 * laid out again is signed again. */
(function (global) {
  'use strict';
  var D = global.Dressing, T = D.TOOLS, SW = global.StationWalks;
  var wallPoint = T.wallPoint, wallLen = T.wallLen, wallPlate = T.wallPlate, tube = T.tube, neonText = T.neonText, textWidth = T.textWidth, shade = T.shade;

  function roomById(plan, id) { return plan.rooms.filter(function (r) { return r.id === id; })[0] || null; }

  /* ---- SIGNS ------------------------------------------------------------- */
  /* The berths whose way from here is through a door ahead of you, in order.
   * Four at the most: a sign is read at a walk. */
  function berthsAhead(plan, room, x, z, fx, fz) {
    var near = [];
    (plan.bays || []).forEach(function (b) {
      var d = SW.firstDoor(plan, room.id, b.id);
      if (!d) return;
      var a = ((d.x0 + d.x1) / 2 - x) * fx + ((d.z0 + d.z1) / 2 - z) * fz;
      if (a > 2) near.push({ n: b.index + 1, a: a });
    });
    near.sort(function (p, q) { return p.a - q.a || p.n - q.n; });
    return near.slice(0, 4).map(function (p) { return p.n; }).sort(function (p, q) { return p - q; });
  }
  function signFace(plan, room, x, z, fx, fz) {
    var to = ['concourse', 'cargo', 'bar'], word = { concourse: 'CONCOURSE', cargo: 'CARGO HALL', bar: 'BAR' };
    var a = SW.arrow(plan, room, x, z, fx, fz, 'concourse');
    if (a) return { text: a === '>' ? 'CONCOURSE >' : a + ' CONCOURSE', col: '#3ff0ff' };
    var n = berthsAhead(plan, room, x, z, fx, fz);
    if (n.length) return { text: '^ BERTH ' + n.join(' '), col: '#ffb43f' };
    for (var i = 1; i < to.length; i++) {
      a = SW.arrow(plan, room, x, z, fx, fz, to[i]);
      if (a) return { text: a === '>' ? word[to[i]] + ' >' : a + ' ' + word[to[i]], col: '#3ff0ff' };
    }
    return null;
  }
  /* Over every doorway of a room but the berths' own, what is through it. */
  var NAMES = { concourse: 'CONCOURSE', cargohall: 'CARGO HALL', bar: 'BAR', crewhall: 'CREW', liftlobby: 'LIFTS', place: null };
  var PLACE_WORD = { lounge: 'LOUNGE', noodles: 'NOODLES', lockers: 'LOCKERS', workshop: 'WORKSHOP', pods: 'SLEEP', garden: 'GARDEN' };
  var PLACE_COL = { lounge: '#8fd8ff', noodles: '#ff4a3a', lockers: '#ffb43f', workshop: '#ffb43f', pods: '#c59bff', garden: '#5aff9c' };
  function doorNames(K, plan, room) {
    plan.doors.forEach(function (d) {
      if (d.back || d.low || d.slide || (d.a !== room.id && d.b !== room.id)) return;
      var to = roomById(plan, d.a === room.id ? d.b : d.a);
      if (!to || to.kind === 'stair') return;
      var word = to.kind === 'place' ? PLACE_WORD[to.what] : NAMES[to.kind];
      if (!word && to.kind === 'corridor') {
        /* A corridor is named for what is along it. */
        var n = (plan.bays || []).filter(function (b) { var f = SW.firstDoor(plan, room.id, b.id); return f === d; }).map(function (b) { return b.index + 1; });
        word = n.length ? 'BERTHS ' + n.slice(0, 5).join(' ') : null;
        if (!word) { var w = SW.firstDoor(plan, room.id, 'concourse') === d ? 'CONCOURSE' : null; word = w; }
      }
      if (!word) return;
      var side = T.sideOfDoor(room, d), P = wallPoint(room, side), u = T.doorU(room, side, d);
      var h = Math.min(0.34, (room.y1 - d.h - 0.3) * 0.62), v = d.h + 0.14;
      if (h < 0.14) return;
      var hw = textWidth(word, h) / 2 + 0.2, L = wallLen(room, side);
      if (u - hw < 0.05 || u + hw > L - 0.05) return;
      wallPlate(K, P, u - hw, v, u + hw, v + h + 0.2, 0.12, '#0b0d10', { bias: -0.02 });
      neonText(K, P, word, u, v + 0.1, h, 0.135, to.kind === 'place' ? PLACE_COL[to.what] : to.kind === 'corridor' ? '#ffb43f' : '#3ff0ff');
    });
  }

  /* ---- A CORRIDOR --------------------------------------------------------- */
  /* Everything in it is laid along it: `q` takes along, across and up, and
   * the corridor may run either way. */
  function dressWalk(plan, room, rng) {
    var K = T.Kit(), H = room.y1, ax = room.x1 - room.x0 > room.z1 - room.z0 ? 'x' : 'z';
    var a0 = ax === 'z' ? room.z0 : room.x0, L = ax === 'z' ? room.z1 - room.z0 : room.x1 - room.x0;
    var c0 = ax === 'z' ? room.x0 : room.z0, W = ax === 'z' ? room.x1 - room.x0 : room.z1 - room.z0;
    var sides = ax === 'z' ? ['x0', 'x1'] : ['z0', 'z1'], look = T.style();
    function at(a, c, y) { return ax === 'z' ? [c0 + c, y, a0 + a] : [a0 + a, y, c0 + c]; }
    function flat(a, b, c, d, y, col, o) { K.quad([at(a, c, y), at(b, c, y), at(b, d, y), at(a, d, y)], col, o || { bias: -0.012 }); }
    function box(a, b, c, d, y0, y1, col, o) { var p = at(a, c, y0), q = at(b, d, y1); K.box(p[0], y0, p[2], q[0], y1, q[2], col, o); }
    function dead() { return look.dead && rng.next() < look.dead; }
    /* Lamps across the ceiling every `step`, `w` of the corridor wide. */
    function lamps(step, w, col, len) {
      var n = Math.max(1, Math.round(L / step));
      for (var i = 0; i < n; i++) {
        var a = L * (i + 0.5) / n, off = dead();
        box(a - len / 2 - 0.05, a + len / 2 + 0.05, W / 2 - w / 2 - 0.05, W / 2 + w / 2 + 0.05, H - 0.12, H, '#2a2e33');
        flat(a - len / 2, a + len / 2, W / 2 - w / 2, W / 2 + w / 2, H - 0.125, off ? '#2a2c2e' : (look.fixture || col), { lit: !off, bias: -0.05 });
      }
    }
    /* Something standing off a wall: `d` of it, and solid to look at. */
    function slab(P, u0, v0, u1, v1, d, col) {
      var a = P(u0, 0, 0.01), b = P(u1, 0, d);
      K.box(Math.min(a[0], b[0]), v0, Math.min(a[2], b[2]), Math.max(a[0], b[0]), v1, Math.max(a[2], b[2]), col, { under: 0.5 });
    }
    var narrow = W < 3.4;
    T.grime(K, rng, room, Math.round(L / ({ ring: 9, fab: 20, skimmer: 6, ground: 5 }[plan.shape] || 3)), '#25292d');

    if (plan.shape === 'ring') {
      /* WHERE THE PASSENGERS ARE: a runner down the middle, light along both
       * edges of the ceiling and the foot of both walls. */
      flat(0, L, W * 0.24, W * 0.76, 0.004, '#34506a');
      flat(0, L, W * 0.24, W * 0.24 + 0.07, 0.006, '#c8a85a', { bias: -0.02 }); flat(0, L, W * 0.76 - 0.07, W * 0.76, 0.006, '#c8a85a', { bias: -0.02 });
      for (var g = 0; g < L - 0.2; g += 6) {
        var off = dead(), e = Math.min(L, g + 5.7);
        [0.12, W - 0.42].forEach(function (c) { flat(g, e, c, c + 0.3, H - 0.03, off ? '#2a2c2e' : (look.fixture || '#fff1d6'), { lit: !off, bias: -0.05 }); });
      }
      box(0, L, W / 2 - 0.5, W / 2 + 0.5, H - 0.25, H, '#5d666e');
      sides.forEach(function (s) {
        var P = wallPoint(room, s);
        D.wallSpans(plan, room, s).forEach(function (sp) {
          if (sp[1] - sp[0] < 1.5) return;
          if (room.view && room.view.side === s) return;
          wallPlate(K, P, sp[0], 0.06, sp[1], 0.14, 0.03, '#8fd8ff', { lit: true, bias: -0.04 });
          /* Panels, a hand apart. */
          for (var u = sp[0] + 0.2; u + 2.2 < sp[1]; u += 2.4) wallPlate(K, P, u, 3.15, u + 2.2, 4.3, 0.03, '#8b6f4e', { bias: -0.02, mat: 'laminate' });
        });
      });
    } else if (plan.shape === 'cradle') {
      /* WHERE THE WORK IS: lamps in pairs, steel plate down the middle for
       * the carts, cable and air lines along both walls, racks of parts. */
      lamps(7, Math.min(2.2, W * 0.5), '#ffe3b0', 0.35);
      for (var p = 0.2; p < L - 1.3; p += 1.25) flat(p, p + 1.18, W * 0.22, W * 0.78, 0.004, Math.round(p / 1.25) % 2 ? '#3a3f3b' : '#414741');
      [[0.1, 0.22], [W - 0.22, W - 0.1]].forEach(function (c) { flat(0, L, c[0], c[1], 0.005, '#e08a2c'); });
      sides.forEach(function (s) {
        var P = wallPoint(room, s), LW = wallLen(room, s);
        /* Over the doors, the whole way: two lines and a tray of cable. */
        [[4.0, 0.06, '#8a4a1c'], [4.2, 0.045, '#3c5a68'], [4.45, 0.09, '#2b2f33']].forEach(function (r) {
          var a = P(0, r[0] - r[1], 0.05), b = P(LW, r[0] + r[1], 0.05 + r[1] * 2);
          K.box(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2]), r[2], { under: 0.5 });
        });
        D.wallSpans(plan, room, s).forEach(function (sp) {
          for (var u = sp[0] + 0.6; u + 1.8 < sp[1]; u += 7.5) {
            var k = rng.next();
            if (k < 0.45) {
              /* A hose on a reel. */
              wallPlate(K, P, u, 0.9, u + 0.9, 1.8, 0.06, '#8a1f1f', { bias: -0.03 });
              for (var r2 = 0.34; r2 > 0.1; r2 -= 0.1) wallPlate(K, P, u + 0.45 - r2, 1.35 - r2, u + 0.45 + r2, 1.35 + r2, 0.1 - r2 * 0.05, r2 > 0.3 ? '#1b1d1f' : '#3a3f45', { bias: -0.04 });
            } else if (k < 0.8) {
              /* Spares in bins. */
              wallPlate(K, P, u, 0.3, u + 1.7, 2.1, 0.05, '#2b2f33', { bias: -0.03 });
              for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) wallPlate(K, P, u + 0.06 + i * 0.41, 0.38 + j * 0.42, u + 0.42 + i * 0.41, 0.7 + j * 0.42, 0.07, rng.pick(['#3a5a7a', '#8a6a2a', '#5a5f64', '#7a3a2a']), { bias: -0.04 });
            }
          }
        });
      });
    } else if (plan.shape === 'refinery') {
      /* WHERE THE PIPES GO: grating down the middle with a light under it, lines
       * along both walls from knee height to the roof, a valve every so often. */
      lamps(6, Math.min(2.6, W * 0.5), '#ffd9a0', 0.4);
      flat(0, L, W * 0.3, W * 0.7, 0.004, '#2c2a27');
      for (var gr = 0.3; gr < L - 0.3; gr += 0.6) flat(gr, gr + 0.34, W * 0.31, W * 0.69, 0.006, '#6a655c', { bias: -0.014 });
      [[W * 0.29, W * 0.3], [W * 0.7, W * 0.71]].forEach(function (c) { flat(0, L, c[0], c[1], 0.007, '#ff9a3a', { lit: true, bias: -0.02 }); });
      sides.forEach(function (s, si) {
        var P = wallPoint(room, s), LW = wallLen(room, s);
        [[H - 0.5, 0.2, '#b5541f'], [H - 0.98, 0.14, '#8f968f'], [H - 1.32, 0.09, '#3c6a78']].forEach(function (r) {
          var a = P(0, r[0] - r[1], 0.06), b = P(LW, r[0] + r[1], 0.06 + r[1] * 2);
          K.box(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2]), r[2], { under: 0.5 });
        });
        D.wallSpans(plan, room, s).forEach(function (sp) {
          if (sp[1] - sp[0] < 3) return;
          [[0.45, 0.09, '#d9a521'], [0.72, 0.07, '#3c6a78']].forEach(function (r) { slab(P, sp[0] + 0.5, r[0] - r[1], sp[1] - 0.5, r[0] + r[1], 0.06 + r[1], r[2], { bias: -0.02 }); });
          for (var u = sp[0] + 1.6; u + 1.4 < sp[1]; u += 9) {
            var k = rng.next();
            slab(P, u - 0.05, 0.3, u + 0.05, H - 1.4, 0.12, '#8f968f', { bias: -0.03 });
            slab(P, u - 0.28, 1.2, u + 0.28, 1.76, 0.18, '#a5341c', { bias: -0.04 }); slab(P, u - 0.13, 1.35, u + 0.13, 1.61, 0.19, '#2b2724', { bias: -0.05 });
            if (k < 0.6) { wallPlate(K, P, u + 0.6, 1.3, u + 1.3, 2.1, 0.07, '#2b2f33', { bias: -0.03 }); for (var g3 = 0; g3 < 3; g3++) wallPlate(K, P, u + 0.68 + g3 * 0.2, 1.45, u + 0.82 + g3 * 0.2, 1.5 + rng.range(0.1, 0.5), 0.08, rng.pick(['#5aff9c', '#ffb43f', '#3ff0ff']), { lit: true, bias: -0.04 }); }
          }
        });
      });
    } else if (plan.shape === 'yard') {
      /* THE GALLERY: a rail for the plate carts down the bays' side, a way to
       * walk down the windows' side, frames overhead like a hull's. */
      lamps(8, Math.min(3, W * 0.45), '#e8f0ff', 0.4);
      [0.24, 0.42].forEach(function (c) { flat(0, L, W * c - 0.05, W * c + 0.05, 0.006, '#aab4bc', { bias: -0.014 }); flat(0, L, W * c + 0.07, W * c + 0.14, 0.005, '#1b1d1f', { bias: -0.012 }); });
      flat(0, L, W * 0.52, W * 0.54, 0.005, '#d9a521'); flat(0, L, W * 0.55, W * 0.95, 0.004, '#5d5245');
      for (var f2 = 0.6; f2 < L - 0.6; f2 += 6) {
        box(f2, f2 + 0.3, 0, W, H - 0.5, H - 0.12, '#7f8b96', { under: 0.5 });
        [[0, 0.16], [W - 0.16, W]].forEach(function (c) { box(f2, f2 + 0.3, c[0], c[1], H - 1.5, H - 0.12, '#7f8b96', { under: 0.5 }); });
      }
      sides.forEach(function (s) {
        var P = wallPoint(room, s);
        if (room.view && room.view.side === s) return;
        D.wallSpans(plan, room, s).forEach(function (sp) {
          for (var u = sp[0] + 0.8; u + 3.2 < sp[1]; u += 8) {
            var k = rng.next();
            /* Plate against the wall, or the drawing of what is being built. */
            if (k < 0.5) for (var i = 0; i < 4; i++) wallPlate(K, P, u + i * 0.18, 0.05, u + 2.2 + i * 0.18, 1.9 - i * 0.16, 0.05 + i * 0.05, i % 2 ? '#8b5a36' : '#8b97a2', { bias: -0.03 - i * 0.01 });
            else if (k < 0.85) {
              wallPlate(K, P, u, 1.1, u + 2.8, 2.7, 0.04, '#173a5e', { bias: -0.03 });
              [[0.3, 1.8, 2.5, 1.84], [0.5, 1.5, 2.1, 1.54], [0.5, 2.1, 2.1, 2.14], [0.48, 1.5, 0.52, 2.14], [2.08, 1.5, 2.12, 2.14], [1.2, 1.3, 1.24, 2.4]].forEach(function (q) { wallPlate(K, P, u + q[0], q[1], u + q[2], q[3], 0.045, '#bfe0ff', { bias: -0.04 }); });
            }
          }
        });
      });
    } else if (plan.shape === 'fab' || plan.shape === 'skimmer') {
      var clean = plan.shape === 'fab', glow = clean ? '#f4fbff' : '#d8ffee', edge = clean ? '#3ff0ff' : '#5aff9c';
      /* One line of light down the middle, and a rail at the hand. A fab is as
       * white as what it makes needs; a skimmer's is ducted, for the gas. */
      for (var lg = 0; lg < L - 0.2; lg += 5) { var o2 = dead(); flat(lg, Math.min(L, lg + 4.8), W / 2 - 0.22, W / 2 + 0.22, H - 0.03, o2 ? '#2a2c2e' : (look.fixture || glow), { lit: !o2, bias: -0.05 }); }
      for (var tl = 0; tl < L - 0.1; tl += 1.5) flat(tl, tl + 0.03, 0, W, 0.004, clean ? '#7e868c' : '#39444a');
      [[0.12, 0.18], [W - 0.18, W - 0.12]].forEach(function (c) { flat(0, L, c[0], c[1], 0.006, edge, { lit: true, bias: -0.02 }); });
      if (!clean) [[0.1, 0.75], [W - 0.75, W - 0.1]].forEach(function (c) {
        box(0, L, c[0], c[1], H - 0.72, H - 0.08, '#8fa9b0', { under: 0.5 });
        for (var bd = 1; bd < L - 0.2; bd += 3) box(bd, bd + 0.14, c[0] - 0.04, c[1] + 0.04, H - 0.77, H - 0.04, '#5f767d', { under: 0.5 });
      });
      sides.forEach(function (s) {
        var P = wallPoint(room, s);
        if (room.view && room.view.side === s) return;
        D.wallSpans(plan, room, s).forEach(function (sp) {
          if (sp[1] - sp[0] < 1.5) return;
          slab(P, sp[0] + 0.1, 0.98, sp[1] - 0.1, 1.06, 0.09, '#9aa4aa', { bias: -0.03 });
          for (var u = sp[0] + 0.6; u + 1.9 < sp[1]; u += 7) {
            var k = rng.next();
            if (clean && k < 0.55) { wallPlate(K, P, u, 1.3, u + 1.8, 2.5, 0.03, '#10222c', { bias: -0.03 }); for (var w3 = 0; w3 < 12; w3++) wallPlate(K, P, u + 0.1 + (w3 % 4) * 0.42, 1.38 + Math.floor(w3 / 4) * 0.36, u + 0.44 + (w3 % 4) * 0.42, 1.66 + Math.floor(w3 / 4) * 0.36, 0.04, rng.pick(['#3ff0ff', '#2a8fb0', '#c59bff', '#1d5a72']), { lit: true, bias: -0.04 }); }
            else if (!clean && k < 0.6) for (var i2 = 0; i2 < 3; i2++) { slab(P, u + i2 * 0.5, 0.06, u + 0.38 + i2 * 0.5, 1.6, 0.34, rng.pick(['#d8dfe2', '#6a94a4', '#c8b878']), { bias: -0.03 }); slab(P, u + 0.12 + i2 * 0.5, 1.6, u + 0.26 + i2 * 0.5, 1.78, 0.22, '#5a5f64', { bias: -0.03 }); }
          }
        });
      });
    } else if (plan.shape === 'ground') {
      /* A PORT WITH A TOWN OUTSIDE IT: tile, planters against the walls, warm
       * lamps, and a way marked down each side for who keeps left. */
      lamps(4.5, Math.min(1.4, W * 0.34), '#ffe9c4', 0.5);
      for (var tg = 0; tg < L - 0.01; tg += 1.2) flat(tg, tg + 0.04, 0, W, 0.004, '#5d564c');
      for (var tc = 1; tc < W; tc += 1.2) flat(0, L, tc, tc + 0.04, 0.004, '#5d564c');
      flat(0, L, W / 2 - 0.05, W / 2 + 0.05, 0.006, '#5fb8c9', { bias: -0.014 });
      sides.forEach(function (s) {
        var P = wallPoint(room, s);
        D.wallSpans(plan, room, s).forEach(function (sp) {
          if (sp[1] - sp[0] < 1.5) return;
          wallPlate(K, P, sp[0], 0, sp[1], 0.9, 0.03, '#7a6a55', { bias: -0.015 }); wallPlate(K, P, sp[0], 0.9, sp[1], 0.97, 0.05, '#c8a85a', { bias: -0.02 });
          for (var u = sp[0] + 1; u + 1.8 < sp[1]; u += 11) {
            if (rng.next() > 0.6) continue;
            slab(P, u, 0, u + 1.6, 0.5, 0.34, '#5d564c', { bias: -0.03 });
            for (var lf = 0; lf < 7; lf++) { var lu = u + 0.1 + lf * 0.2; slab(P, lu, 0.5, lu + 0.16, 0.5 + rng.range(0.25, 0.75), rng.range(0.12, 0.3), rng.pick(['#3f6b3a', '#4f7a3a', '#5a7b32']), { bias: -0.03 }); }
          }
        });
      });
    } else {
      /* THE FREIGHT'S WAY THROUGH: hazard edges, arrows down the floor, and a
       * rail overhead that the baskets go by on. */
      lamps(5, Math.min(1.8, W * 0.42), '#cfe2ff', 0.36);
      for (var z = 0; z < L - 0.01; z += 0.5) {
        var col = Math.round(z / 0.5) % 2 ? '#d9a521' : '#1a1c1e';
        [[0.05, 0.25], [W - 0.25, W - 0.05]].forEach(function (c) { flat(z, Math.min(L, z + 0.5), c[0], c[1], 0.005, col); });
      }
      if (!narrow) {
        box(0, L, 0.42, 0.56, H - 0.42, H - 0.3, '#c9a227', { under: 0.5 });
        for (var b = 5 + rng.next() * 4; b < L - 4; b += rng.range(11, 19)) {
          box(b, b + 0.06, 0.46, 0.52, 3.95, H - 0.42, '#202326'); box(b + 1.3, b + 1.36, 0.46, 0.52, 3.95, H - 0.42, '#202326');
          box(b - 0.15, b + 1.5, 0.2, 0.8, 3.45, 3.95, rng.pick(['#7a3a2a', '#3a5a4a', '#4a5a7a', '#8a7a3a']), { under: 0.6 });
        }
        for (var ar = 6; ar < L - 4; ar += 12) {
          [-1, 1].forEach(function (d) {
            var c = W / 2 + d * 0.9, t = ar + d * 0.8;
            K.quad([at(t, c - 0.3, 0.006), at(t + d * 0.7, c, 0.006), at(t + d * 0.7, c, 0.006), at(t, c + 0.3, 0.006)], '#8a949e', { bias: -0.014 });
            flat(Math.min(t, t - d * 1.0), Math.max(t, t - d * 1.0), c - 0.08, c + 0.08, 0.006, '#8a949e', { bias: -0.014 });
          });
        }
      }
      T.ceilingPipes(K, room, sides, H);
    }

    /* Overhead signs, both faces. */
    if (!narrow) {
      var ns = Math.max(1, Math.round(L / 16)), mid = at(0, W / 2, 0);
      for (var si = 0; si < ns; si++) {
        var sa = L * (si + 0.5) / ns, s0 = at(sa, W / 2, 0), fx = ax === 'x' ? 1 : 0, fz = ax === 'z' ? 1 : 0;
        var f = signFace(plan, room, s0[0], s0[2], fx, fz), bk = signFace(plan, room, s0[0], s0[2], -fx, -fz);
        if (!f && !bk) continue;
        T.hangingSign(K, s0[0], s0[2], ax, 1, f ? f.text : '', bk ? bk.text : '', 0.25, f ? f.col : '#3ff0ff', bk ? bk.col : null, H);
      }
    }
    doorNames(K, plan, room);
    return { quads: K.quads, solids: [], seats: [], noStrip: true };
  }

  /* ---- THE PLACES ALONG THE WAY ------------------------------------------- */
  /* Each is a room eleven metres long and seven and a half deep, open along
   * one long side. Laid out from its back wall: u along it, left to right as
   * you face it, and d out from it toward the corridor. */
  var PLACE = {};
  function dressPlace(plan, room, rng) {
    var K = T.Kit(), solids = [], seats = [], H = room.y1;
    var back = { x0: 'x1', x1: 'x0', z0: 'z1', z1: 'z0' }[room.open], P = wallPoint(room, back), L = wallLen(room, back);
    var deep = back[0] === 'x' ? room.x1 - room.x0 : room.z1 - room.z0;
    var s = {
      K: K, P: P, L: L, D: deep, H: H, rng: rng, solids: solids,
      box: function (u0, d0, y0, u1, d1, y1, col, o) {
        var a = P(u0, 0, d0), b = P(u1, 0, d1);
        K.box(Math.min(a[0], b[0]), y0, Math.min(a[2], b[2]), Math.max(a[0], b[0]), y1, Math.max(a[2], b[2]), col, o);
      },
      solid: function (u0, d0, u1, d1) { var a = P(u0, 0, d0), b = P(u1, 0, d1); solids.push([Math.min(a[0], b[0]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[2], b[2])]); },
      prism: function (u, d, r0, r1, y0, y1, n, col, o) { var a = P(u, 0, d); K.prism(a[0], a[2], r0, r1, y0, y1, n, col, o); },
      /* `to`: -1 facing the back wall, 1 facing the corridor. */
      seat: function (u, d, to, high) { var a = P(u, 0, d), b = P(u, 0, d + to); seats.push({ x: a[0], z: a[2], yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), high: !!high }); },
      floor: function (u0, d0, u1, d1, col) { K.quad([P(u0, 0.005, d0), P(u1, 0.005, d0), P(u1, 0.005, d1), P(u0, 0.005, d1)], col, { bias: -0.012 }); },
      lamp: function (u, d, w, l, col) { K.quad([P(u - w / 2, H - 0.06, d - l / 2), P(u + w / 2, H - 0.06, d - l / 2), P(u + w / 2, H - 0.06, d + l / 2), P(u - w / 2, H - 0.06, d + l / 2)], col, { lit: true, bias: -0.05 }); }
    };
    (PLACE[room.what] || PLACE.lounge)(s, room);
    return { quads: K.quads, solids: solids, seats: seats, noStrip: true };
  }
  function pot(s, u, d, tall) {
    var g = s.rng.pick(['#3f6b3a', '#4f7a3a', '#5a6b32']);
    s.box(u - 0.4, d - 0.4, 0, u + 0.4, d + 0.4, 0.5, '#4a443d');
    for (var i = 0; i < 6; i++) {
      var a = i / 6 * 6.28 + s.rng.next(), r = s.rng.range(0.05, 0.26), h = s.rng.range(0.5, tall || 1.2);
      s.box(u + Math.cos(a) * r - 0.07, d + Math.sin(a) * r - 0.07, 0.5, u + Math.cos(a) * r + 0.07, d + Math.sin(a) * r + 0.07, 0.5 + h, shade(g, s.rng.range(0.8, 1.25)));
    }
    s.solid(u - 0.4, d - 0.4, u + 0.4, d + 0.4);
  }
  function sofa(s, u0, u1, d, to) {
    var b = to < 0 ? [d + 0.3, d + 0.48] : [d - 0.48, d - 0.3];
    s.box(u0, d - 0.42, 0.12, u1, d + 0.42, 0.44, '#5a2f3a', { mat: 'vinyl' });
    s.box(u0, b[0], 0.44, u1, b[1], 0.92, '#6a3a46', { mat: 'vinyl' });
    s.solid(u0, d - 0.48, u1, d + 0.48);
    for (var u = u0 + 0.5; u < u1 - 0.3; u += 0.9) s.seat(u, d, to);
  }
  /* Somewhere to sit and look out. */
  PLACE.lounge = function (s) {
    s.floor(0.6, 0.6, s.L - 0.6, s.D - 0.8, '#3a3044');
    sofa(s, 1.3, 4.3, 2.9, -1); sofa(s, 6.7, 9.7, 2.9, -1);
    sofa(s, 1.9, 3.7, 5.6, -1); sofa(s, 7.3, 9.1, 5.6, -1);
    [2.8, 8.2].forEach(function (u) { s.box(u - 0.6, 1.5, 0.3, u + 0.6, 2.0, 0.38, '#5a3a26', { mat: 'wood' }); s.solid(u - 0.6, 1.5, u + 0.6, 2.0); });
    pot(s, 5.5, 1.0, 1.5); pot(s, 0.6, 6.4, 1.3); pot(s, s.L - 0.6, 6.4, 1.3);
    [2.8, 5.5, 8.2].forEach(function (u) { s.lamp(u, 4.2, 1.6, 0.14, '#ffdba8'); });
  };
  /* A counter, stools, and something in the pots. */
  PLACE.noodles = function (s) {
    var R = s.rng, L = s.L, i;
    s.box(1.6, 2.5, 0, L - 2.8, 3.2, 1.05, '#5a3a26', { top: '#3a2618', mat: 'wood' });
    s.box(1.6, 3.2, 0.1, L - 2.8, 3.22, 0.18, '#ffb43f', { lit: true });
    s.solid(1.6, 2.5, L - 2.8, 3.2);
    /* The galley behind it. */
    s.box(0.6, 0.02, 0, L - 1.2, 0.75, 0.95, '#6a7076', { top: '#8a9096' }); s.solid(0.6, 0, L - 1.2, 0.75);
    for (i = 0; i < 4; i++) { s.prism(1.6 + i * 1.5, 0.4, 0.26, 0.28, 0.95, 1.3 + (i % 2) * 0.12, 10, '#9aa0a6'); s.prism(1.6 + i * 1.5, 0.4, 0.2, 0.2, 1.31 + (i % 2) * 0.12, 1.33 + (i % 2) * 0.12, 10, '#d9a04a', { litTop: true }); }
    for (i = 0; i < 2; i++) { s.box(0.6, 0.02, 1.75 + i * 0.5, L - 1.2, 0.35, 1.79 + i * 0.5, '#4a3220', { mat: 'wood' }); for (var b = 0.8; b < L - 1.5; b += 0.34) if (R.next() < 0.75) s.box(b, 0.08, 1.79 + i * 0.5, b + 0.2, 0.28, 1.95 + i * 0.5 + R.next() * 0.1, R.pick(['#c9d8e0', '#c8543a', '#3a6a8a', '#d9a04a'])); }
    s.box(1.3, 2.2, 2.6, L - 2.5, 3.9, 2.7, '#7a1f24', { under: 0.5 });
    for (i = 0; i < 6; i++) { var lu = 1.9 + i * (L - 5) / 5, p = s.P(lu, 0, 3.75); s.K.prism(p[0], p[2], 0.17, 0.17, 2.2, 2.52, 8, '#ff4a3a', { litSide: true, litTop: true, litBottom: true, bottom: true }); }
    neonText(s.K, s.P, 'NOODLES', (L - 1.2) / 2, 2.98, 0.42, 3.96, '#ff4a3a');
    for (i = 0; i < 6; i++) { var su = 2.1 + i * (L - 5.4) / 5; s.prism(su, 3.85, 0.05, 0.05, 0, 0.7, 6, '#8a9096'); s.prism(su, 3.85, 0.2, 0.21, 0.7, 0.78, 8, '#7a1f24'); s.seat(su, 3.85, -1, true); }
    s.box(L - 1.9, 4.6, 0.7, L - 0.9, 5.6, 0.76, '#5a3a26', { mat: 'wood' }); s.box(L - 1.45, 5.05, 0, L - 1.35, 5.15, 0.7, '#8a9096'); s.solid(L - 1.9, 4.6, L - 0.9, 5.6);
    pot(s, 0.6, 6.4, 1.0);
  };
  /* Where the hands who work the bays change. */
  PLACE.lockers = function (s) {
    T.lockers(s.K, s.rng, s.P, 0.5, s.L - 1.9, s.solids);
    T.vending(s.K, s.rng, s.P, s.L - 1.5, s.solids, 'COLD');
    [2.6, 5.0].forEach(function (d) {
      s.box(1.6, d - 0.2, 0.42, s.L - 2.6, d + 0.2, 0.48, '#6a7076'); s.solid(1.6, d - 0.2, s.L - 2.6, d + 0.2);
      [1.9, s.L / 2 - 0.5, s.L - 3].forEach(function (u) { s.box(u, d - 0.1, 0, u + 0.08, d + 0.1, 0.42, '#2b2f33'); });
      for (var u = 2.2; u < s.L - 3; u += 1.1) s.seat(u, d, d < 4 ? 1 : -1);
    });
    /* Suits on a rail, over the far bench. */
    for (var i = 0; i < 4; i++) { var u = 2.4 + i * 1.5; s.box(u, 2.5, 0.48, u + 0.3, 2.72, 0.74, s.rng.pick(['#c9d0d6', '#e08a2c']), { mat: 'vinyl' }); }
    [3.2, 7.6].forEach(function (u) { s.lamp(u, 3.8, 2.2, 0.3, '#dfe9ff'); });
  };
  /* A bench, a wall of tools, and a pump in pieces on a stand. */
  PLACE.workshop = function (s) {
    var R = s.rng, L = s.L, i;
    s.box(0.5, 0.02, 0.86, L - 0.5, 0.85, 0.94, '#5a4a36', { mat: 'wood' }); s.solid(0.5, 0, L - 0.5, 0.85);
    for (i = 0; i < 6; i++) s.box(0.6 + i * (L - 1.9) / 5, 0.05, 0, 1.3 + i * (L - 1.9) / 5, 0.75, 0.86, i % 2 ? '#7a2a2a' : '#3a4a5a');
    wallPlate(s.K, s.P, 0.6, 1.2, L - 0.6, 2.7, 0.04, '#3a3f38', { bias: -0.02 });
    for (i = 0; i < 26; i++) { var u = 0.9 + R.next() * (L - 2), v = 1.35 + R.next() * 1.0; wallPlate(s.K, s.P, u, v, u + R.range(0.05, 0.12), v + R.range(0.18, 0.5), 0.07, R.pick(['#9aa0a6', '#c8543a', '#d9a521', '#5a5f64']), { bias: -0.03 }); }
    for (i = 0; i < 5; i++) s.box(1 + i * 1.9, 0.2, 0.94, 1.3 + i * 1.9 + R.next() * 0.3, 0.55, 1.05 + R.next() * 0.25, R.pick(['#8a949e', '#8a6a2a', '#3a5a7a']));
    s.box(2.2, 3.4, 0, 4.6, 4.8, 0.35, '#d9a521'); s.solid(2.2, 3.4, 4.6, 4.8);
    s.prism(3.4, 4.1, 0.62, 0.62, 0.35, 1.0, 12, '#6e7683'); s.prism(3.4, 4.1, 0.42, 0.5, 1.0, 1.45, 12, '#8a4a1c'); s.prism(3.4, 4.1, 0.1, 0.1, 1.45, 1.9, 8, '#c9d0d6');
    s.box(L - 3.6, 3.5, 0.72, L - 1.6, 4.5, 0.8, '#6a7076'); s.solid(L - 3.6, 3.5, L - 1.6, 4.5);
    [[L - 3.5, 3.6], [L - 1.8, 3.6], [L - 3.5, 4.3], [L - 1.8, 4.3]].forEach(function (q) { s.box(q[0], q[1], 0, q[0] + 0.1, q[1] + 0.1, 0.72, '#2b2f33'); });
    s.prism(L - 2.9, 4.0, 0.25, 0.25, 0.8, 1.0, 10, '#8a949e'); s.prism(L - 2.1, 4.0, 0.16, 0.2, 0.8, 1.15, 8, '#5a5f64');
    /* A hoist over the stand. */
    s.box(0.4, 4.02, s.H - 0.4, L - 0.4, 4.18, s.H - 0.2, '#c9a227', { under: 0.5 }); s.box(3.37, 4.07, 2.2, 3.43, 4.13, s.H - 0.4, '#202326'); s.box(3.25, 4.0, 2.0, 3.55, 4.2, 2.2, '#3a3f45');
    [2, 5.5, 9].forEach(function (u) { s.lamp(u, 1.3, 1.8, 0.25, '#ffe3b0'); });
  };
  /* A bunk by the hour. */
  PLACE.pods = function (s) {
    var n = 4, w = (s.L - 1.6) / n;
    for (var i = 0; i < n; i++) for (var j = 0; j < 2; j++) {
      var u = 0.8 + i * w, y = 0.15 + j * 1.5, on = s.rng.next() < 0.6;
      s.box(u + 0.05, 0.02, y, u + w - 0.05, 2.2, y + 1.4, '#c9d0d6');
      wallPlate(s.K, s.P, u + 0.3, y + 0.22, u + w - 0.3, y + 1.18, 2.215, on ? '#5a4a86' : '#1c1a26', { lit: on, bias: -0.03 });
      wallPlate(s.K, s.P, u + 0.3, y + 0.22, u + w - 0.3, y + 0.42, 2.225, '#e8e4da', { bias: -0.04 });
      wallPlate(s.K, s.P, u + w - 0.25, y + 0.62, u + w - 0.13, y + 0.76, 2.225, on ? '#ff5a3c' : '#5aff9c', { lit: true, bias: -0.04 });
    }
    s.solid(0.8, 0, s.L - 0.8, 2.22);
    for (i = 1; i < n; i += 2) { var lu = 0.8 + i * w; for (var r = 0.4; r < 2.9; r += 0.35) s.box(lu - 0.2, 2.24, r, lu + 0.2, 2.3, r + 0.05, '#8a9096'); s.solid(lu - 0.2, 2.2, lu + 0.2, 2.35); }
    sofa(s, 2.2, 5.0, 5.4, -1); pot(s, 6.4, 5.4, 1.0);
    T.vending(s.K, s.rng, s.P, s.L - 0.98 - 0.9, [], '');
    [3, 8].forEach(function (u) { s.lamp(u, 4.4, 1.4, 0.16, '#a98fe0'); });
  };
  /* Green, under lamps. The air is better in here. */
  PLACE.garden = function (s) {
    var R = s.rng, L = s.L;
    s.floor(0.3, 0.3, L - 0.3, s.D - 0.9, '#4a4538');
    function bed(u0, d0, u1, d1, tall) {
      s.box(u0, d0, 0, u1, d1, 0.5, '#6a5a48', { top: '#33281c', mat: 'wood' }); s.solid(u0, d0, u1, d1);
      var n = Math.round((u1 - u0) * (d1 - d0) * 5);
      for (var i = 0; i < n; i++) {
        var u = R.range(u0 + 0.12, u1 - 0.12), d = R.range(d0 + 0.12, d1 - 0.12), h = R.range(0.2, 0.7), c = R.pick(['#3f6b3a', '#4f7a3a', '#5a6b32', '#2f5a38', '#6a8a3a']);
        s.box(u - 0.09, d - 0.09, 0.5, u + 0.09, d + 0.09, 0.5 + h, shade(c, R.range(0.8, 1.2)));
        if (R.next() < 0.16) s.box(u - 0.06, d - 0.06, 0.5 + h, u + 0.06, d + 0.06, 0.58 + h, R.pick(['#e0607a', '#e8d05a', '#d8d8f0']));
      }
      if (tall) for (var t = u0 + 0.9; t < u1 - 0.5; t += 2.3) {
        var td = (d0 + d1) / 2; s.prism(t, td, 0.09, 0.06, 0.5, 2.0, 6, '#5a4630');
        for (var k = 0; k < 5; k++) { var a = k * 1.26 + R.next(), q = 0.35; s.box(t + Math.cos(a) * q - 0.34, td + Math.sin(a) * q * 0.7 - 0.3, 1.7 + R.next() * 0.5, t + Math.cos(a) * q + 0.34, td + Math.sin(a) * q * 0.7 + 0.3, 2.3 + R.next() * 0.5, shade('#4f7a3a', R.range(0.75, 1.2))); }
      }
    }
    bed(0.4, 0.2, L - 0.4, 1.5, true); bed(0.9, 3.5, 4.1, 4.6, false); bed(L - 4.1, 3.5, L - 0.9, 4.6, false);
    sofa(s, 1.4, 3.6, 5.5, 1); sofa(s, L - 3.6, L - 1.4, 5.5, 1);
    [2.2, 5.5, 8.8].forEach(function (u) { s.lamp(u, 0.9, 2.4, 0.2, '#ffd0ff'); s.lamp(u, 4.0, 2.0, 0.16, '#fff6e0'); });
  };

  D.DRESSERS.place = dressPlace;
  global.WalkDress = { walk: dressWalk, place: dressPlace, doorNames: doorNames, signFace: signFace };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.WalkDress;
})(typeof window !== 'undefined' ? window : globalThis);
