/* fabfloor.js - the floor of a microchip fab you can go to (2026-12-26).
 *
 * Astra asked for the inside of the chip fab, laid out in the style of the
 * rest of the game and walked the way ships' insides are, and of floating
 * there or walking it in grip boots picked floating. This is that floor:
 * where it is, how you move in it, and what stands in it.
 *
 * WHERE IT IS. The fabs are in the station's hub, where there is no weight,
 * and the berths hang below in the weight. The hub is 0.8 to 4 km up from
 * them depending on the fab (radii run 1.3 to 6.7 km), and the discs are 136
 * to 730 m apart: too far to walk or to float. So there is a crew lift (in
 * the wall of the ships' own shaft, tools/make-fab-station.cjs crewLiftSlot)
 * and one floor by the dock's back wall that people go to. The machines run
 * the discs behind it.
 *
 * IN METRES, NOT IN THE MODEL'S UNITS. The model is one size and is drawn at
 * five times that range; rooms scaled with it would be cupboards at one fab
 * and cathedrals at the next. They are the same size everywhere, stood at
 * one place on the model that is measured (anchor, below): outside the lit
 * windows by the fab's door.
 *
 * THE SAME PLAN AS EVERY OTHER DECK, WITH A THIRD DIRECTION. Rooms are boxes
 * and the doors are the only way between them (walk.js), but a room may be
 * over or under another, so each has a floor and a head (y0, y1) and a door
 * may be in a floor. `cells` and `ways` are all of it. `rooms` and `doors`
 * are the ones on the level the lift comes in at, in walk.js's own format,
 * so npc.js walks the staff through them with the routes it has.
 *
 *      x across, y up, z aft from the dock's back wall, metres.
 *
 * MOVING. The keys are the spacewalk's (eva.js): WASD, Space and Ctrl or C,
 * X to stop. Indoors there is always something to push on, so:
 *   within reach of a wall you push off it, up to PUSH_V;
 *   out in the middle you can only fan the air, slowly (PADDLE_V), which is
 *     what makes it impossible to be stuck in mid-air;
 *   what speed you have you keep, all but what the air takes;
 *   letting go of the keys by a wall, you steady yourself on it.
 */
(function (global) {
  'use strict';

  var EYE = 1.65;              // m, standing: walk.js's
  var BODY = 0.32;             // m: nearest an eye comes to a wall
  var REACH = 1.6;             // m: an arm or a leg, to something to push on
  var USE = 2.4;               // m: E
  var PUSH_A = 5, PUSH_V = 2.2, HURRY_V = 3.6;       // m/s^2, m/s: off a wall, and with Shift
  var PADDLE_A = 0.9, PADDLE_V = 1.0;                // fanning the air
  var STOP_A = 9;              // m/s^2: a hand on a rail
  var AIR_S = 25;              // s: for the air to take most of your way off you
  var STEADY_S = 1.4;          // s: the same, with a wall in reach and no key held
  var STEER_S = 0.7;           // s: for a push to turn what way you had into the way you want
  var BUMP = 0.12;             // of your speed, back off a wall
  var DOOR_NEAR = 3.4, DOOR_S = 0.9;                 // walk.js's sliding doors
  var TILE = 2;

  function hx(h, k) {
    var n = parseInt(h.slice(1), 16);
    return '#' + [16, 8, 0].map(function (s) {
      return ('0' + Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k))).toString(16)).slice(-2);
    }).join('');
  }

  /* ---- the plan ------------------------------------------------------------ */
  function layout(portId, opts) {
    opts = opts || {};
    var cells = [], ways = [], items = [];
    function room(id, kind, x0, x1, y0, y1, z0, z1, label) {
      var r = { id: id, kind: kind, x0: x0, x1: x1, y0: y0, y1: y1, z0: z0, z1: z1, label: label };
      cells.push(r);
      return r;
    }
    /* A way through a shared wall: `at` where the wall is on `axis`; the
     * opening's middle and size on the other two (x before y before z). Its
     * box reaches 0.8 m into each room, as walk.js's doors do. */
    function way(a, b, axis, at, c1, c2, s1, s2, o) {
      var d = { a: a.id, b: b.id, axis: axis, at: at }, k;
      var ax = AXES[axis];
      d[axis + '0'] = at - 0.8; d[axis + '1'] = at + 0.8;
      d[ax[0] + '0'] = c1 - s1 / 2; d[ax[0] + '1'] = c1 + s1 / 2;
      d[ax[1] + '0'] = c2 - s2 / 2; d[ax[1] + '1'] = c2 + s2 / 2;
      if (axis !== 'y') { d.w = axis === 'x' ? s2 : s1; d.h = d.y1; }
      for (k in (o || {})) d[k] = o[k];
      if (d.slide) { d.open = 0; d.shut = true; }
      ways.push(d);
      return d;
    }
    function item(kind, cell, x, y, z, label, extra) {
      var it = { kind: kind, cell: cell.id, x: x, y: y, z: z, label: label, labelY: y + 0.55 };
      for (var k in (extra || {})) it[k] = extra[k];
      items.push(it);
      return it;
    }

    /* THE LIFT HEAD: where the lift lets you out, in no weight, with a
     * window the width of the room onto the dock the ships come in by. */
    var lift = room('lift', 'fablift', 4, 7, 0, 3, 3, 6, 'Crew lift');
    var head = room('head', 'fabhead', -5, 4, 0, 4, 0, 9, 'Lift head  \u00b7  no weight');
    var lock = room('lock', 'fablock', -9, -5, 0, 3.2, 2.5, 6.5, 'Lock  \u00b7  to the heavy berth');
    way(lift, head, 'x', 4, 1.2, 4.5, 2.4, 1.8, { slide: true, id: 'car' });
    way(lock, head, 'x', -5, 1.3, 4.5, 2.6, 3.0, { slide: true, id: 'lock' });
    head.window = { x0: -4, x1: 3, y0: 0.9, y1: 3.1 };
    item('fablift', lift, 6.7, 1.5, 4.5, '\u25BC  Crew lift  \u00b7  down to the berths', { aim: true });
    item('fablock', lock, -8.7, 1.5, 4.5, '\u25BC  The heavy berth');

    var plan = {
      portId: portId, fab: true, float: true, livery: opts.livery || 'civ', size: opts.size || 'm',
      cells: cells, ways: ways, items: items, solids: {},
      /* In the car, facing its door. */
      spawn: { x: 5.4, y: EYE, z: 4.5, yaw: -Math.PI / 2 },
      car: ways[0]
    };
    plan.byId = {};
    cells.forEach(function (r) { plan.byId[r.id] = r; plan.solids[r.id] = []; });
    /* The level everybody can walk: walk.js's and npc.js's plan. */
    plan.rooms = cells.filter(function (r) { return r.y0 === 0; });
    plan.doors = ways.filter(function (d) { return d.axis !== 'y' && plan.byId[d.a].y0 === 0 && plan.byId[d.b].y0 === 0; });
    furnish(plan);
    return plan;
  }
  var AXES = { x: ['y', 'z'], y: ['x', 'z'], z: ['x', 'y'] };

  /* ---- where you can be ----------------------------------------------------- */
  function within(b, x, y, z, m) {
    return x > b.x0 + m && x < b.x1 - m && y > b.y0 + m && y < b.y1 - m && z > b.z0 + m && z < b.z1 - m;
  }
  function cellAt(plan, x, y, z) {
    for (var i = 0; i < plan.cells.length; i++) if (within(plan.cells[i], x, y, z, -1e-9)) return plan.cells[i];
    return null;
  }
  function free(plan, x, y, z) {
    var i, c = null, ok = false;
    for (i = 0; i < plan.cells.length && !ok; i++) if (within(plan.cells[i], x, y, z, BODY)) { c = plan.cells[i]; ok = true; }
    for (i = 0; i < plan.ways.length && !ok; i++) {
      var d = plan.ways[i];
      if (d.shut) continue;
      /* In the thickness of the wall you clear the jambs; along the way
       * through there is nothing to clear. */
      if (d.axis === 'x' ? (x > d.x0 && x < d.x1 && y > d.y0 + BODY && y < d.y1 - BODY && z > d.z0 + BODY && z < d.z1 - BODY)
        : d.axis === 'y' ? (y > d.y0 && y < d.y1 && x > d.x0 + BODY && x < d.x1 - BODY && z > d.z0 + BODY && z < d.z1 - BODY)
        : (z > d.z0 && z < d.z1 && x > d.x0 + BODY && x < d.x1 - BODY && y > d.y0 + BODY && y < d.y1 - BODY)) ok = true;
    }
    if (!ok) return false;
    c = c || cellAt(plan, x, y, z);
    var S = c ? plan.solids[c.id] : [];
    for (i = 0; i < S.length; i++) if (within(S[i], x, y, z, -BODY)) return false;
    return true;
  }
  /* How far the nearest thing to push on is: a wall of the room, or
   * something standing in it. */
  function nearest(plan, x, y, z) {
    var c = cellAt(plan, x, y, z);
    if (!c) return 0;
    var d = Math.min(x - c.x0, c.x1 - x, y - c.y0, c.y1 - y, z - c.z0, c.z1 - z);
    plan.solids[c.id].forEach(function (b) {
      var dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      d = Math.min(d, Math.hypot(dx, dy, dz));
    });
    return d;
  }

  /* ---- moving --------------------------------------------------------------- */
  function start(plan) {
    var s = plan.spawn;
    return { plan: plan, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, yaw: s.yaw, pitch: 0, near: null,
             crouch: 0, gait: 0, phase: 0, dy: s.y - EYE };
  }
  function ahead(w) {
    var cp = Math.cos(w.pitch);
    return [Math.sin(w.yaw) * cp, Math.sin(w.pitch), Math.cos(w.yaw) * cp];
  }
  var TURN = 2.2;              // rad/s on the arrow keys, walk.js's
  function step(w, keys, dt) {
    keys = keys || {};
    dt = Math.max(0, Math.min(0.1, dt || 0));
    if (keys.arrowleft) w.yaw -= TURN * dt;
    if (keys.arrowright) w.yaw += TURN * dt;
    if (keys.arrowup) look(w, 0, TURN * 0.6 * dt);
    if (keys.arrowdown) look(w, 0, -TURN * 0.6 * dt);
    var F = ahead(w), R = [Math.cos(w.yaw), 0, -Math.sin(w.yaw)], v = [w.vx || 0, w.vy || 0, w.vz || 0];
    var f = (keys.w ? 1 : 0) - (keys.s ? 1 : 0), r = (keys.d ? 1 : 0) - (keys.a ? 1 : 0), u = (keys[' '] ? 1 : 0) - (keys.crouch ? 1 : 0);
    var a = [F[0] * f + R[0] * r, F[1] * f + u, F[2] * f + R[2] * r], L = Math.hypot(a[0], a[1], a[2]);
    var hand = nearest(w.plan, w.x, w.y, w.z) <= REACH, i;
    if (keys.x) {
      var sp = Math.hypot(v[0], v[1], v[2]), k0 = sp > 1e-6 ? Math.max(0, 1 - (hand ? STOP_A : PADDLE_A) * dt / sp) : 0;
      for (i = 0; i < 3; i++) v[i] *= k0;
    } else if (L > 1e-6) {
      a = a.map(function (q) { return q / L; });
      var along = v[0] * a[0] + v[1] * a[1] + v[2] * a[2];
      var top = hand ? (keys.shift ? HURRY_V : PUSH_V) : PADDLE_V, gain = (hand ? PUSH_A : PADDLE_A) * dt;
      var want = along < top ? Math.min(top, along + gain) : along;
      /* What you had across the way you are going now goes into the wall
       * you are pushing on, or slowly into the air. */
      var keep = Math.exp(-dt / (hand ? STEER_S : STEER_S * 4));
      for (i = 0; i < 3; i++) v[i] = (v[i] - along * a[i]) * keep + want * a[i];
    } else {
      var kd = Math.exp(-dt / (hand ? STEADY_S : AIR_S));
      for (i = 0; i < 3; i++) v[i] *= kd;
    }
    /* In pieces shorter than half a body, an axis at a time: into a wall at
     * an angle you slide along it, and no frame is long enough to be on the
     * other side of one. */
    var far = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) * dt, bits = Math.max(1, Math.ceil(far / (BODY * 0.5)));
    var h = dt / bits;
    for (var b = 0; b < bits; b++) {
      if (free(w.plan, w.x + v[0] * h, w.y, w.z)) w.x += v[0] * h; else v[0] *= -BUMP;
      if (free(w.plan, w.x, w.y + v[1] * h, w.z)) w.y += v[1] * h; else v[1] *= -BUMP;
      if (free(w.plan, w.x, w.y, w.z + v[2] * h)) w.z += v[2] * h; else v[2] *= -BUMP;
    }
    w.vx = v[0]; w.vy = v[1]; w.vz = v[2];
    settle(w);
    w.near = facing(w);
    return w;
  }
  /* The rest of the game stands a walker on a floor `dy` up and puts the
   * eye over it (render.js buildWalker): the floor that puts it here. */
  function settle(w) {
    var W = global.Walk;
    w.gait = 0;
    w.dy = w.y - (W && W.eyeOf ? W.eyeOf(w) : EYE);
    w.eyeDy = 0;
  }
  /* Straight up and straight down as well: half the hatches are there. */
  function look(w, dyaw, dpitch) {
    w.yaw += dyaw;
    w.pitch = Math.max(-1.5, Math.min(1.5, w.pitch + dpitch));
  }
  function facing(w) {
    var best = null, bs = Infinity, F = ahead(w), c = cellAt(w.plan, w.x, w.y, w.z);
    w.plan.items.forEach(function (it) {
      if (it.silent || !c || it.cell !== c.id) return;
      var d = [it.x - w.x, it.y - w.y, it.z - w.z], L = Math.hypot(d[0], d[1], d[2]);
      if (L > USE) return;
      var cos = L > 1e-6 ? (d[0] * F[0] + d[1] * F[1] + d[2] * F[2]) / L : 1;
      if (L > 0.3 && cos < 0.5) return;
      var s = (1 - cos) * 6 + L * 0.2;
      if (s < bs) { bs = s; best = it; }
    });
    return best;
  }
  /* The sliding doors, as walk.js's: open for whoever is near, and for a
   * door `hold` names. The car's is the ride's to work while it runs. */
  function updateDoors(plan, w, dt, hold, riding) {
    var moved = false;
    plan.ways.forEach(function (d) {
      if (!d.slide) return;
      var cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2, cz = (d.z0 + d.z1) / 2;
      var want = (w && Math.hypot(w.x - cx, w.y - cy, w.z - cz) < DOOR_NEAR) || (hold && hold[d.id]);
      if (d === plan.car && riding) want = false;
      var o = Math.max(0, Math.min(1, d.open + (want ? 1 : -1) * dt / DOOR_S));
      if (o !== d.open) moved = true;
      d.open = o; d.shut = o < 0.85;
    });
    if (moved) plan._live = null;
    return moved;
  }

  /* ---- THE CREW LIFT ----------------------------------------------------------
   * A real one would take minutes: 2.5 km at 20 m/s, which is as fast as
   * the fastest there are, is two and a quarter. Nobody
   * wants to stand in a box that long, and a lift that hurried without a
   * word would make a lie of the distance. So the ride is RIDE_S long
   * whatever the distance, and says so: the panel shows the
   * true height, and the time it would have taken, and the run is simply
   * shown speeded up. Your weight goes as you rise, as it would. */
  var RIDE_S = 7, RIDE_IN = 0.6, LIFT_V = 20, LIFT_A = 1.2;
  /* `run`: km from the berths' deck to the hub, `r` the station's radius. */
  function runKm(r) { return 69.5 / 106.5 * r; }
  function realSeconds(km) { var m = km * 1000; return m > LIFT_V * LIFT_V / LIFT_A ? m / LIFT_V + LIFT_V / LIFT_A : 2 * Math.sqrt(m / LIFT_A); }
  function rideAt(t) {
    var u = Math.max(0, Math.min(1, (t - RIDE_IN) / (RIDE_S - RIDE_IN)));
    return u * u * (3 - 2 * u);
  }

  /* WHERE THE FLOOR IS ON THE MODEL, in the model's own frame (units of the
   * station's radius: x east, y north, z up), measured from the goods car's
   * rest place, which every size of fab has in the same spot relative to its
   * door. The art's own numbers: the car hangs at (0, -30.7, -7) and the
   * lift head's five lit windows are at (9.5, -11.15, 5.28), y up and z out
   * through the dock's mouth, 106.5 of them to the radius.
   *
   * STAND_OFF is how far in front of that wall the plan's own window is
   * put. The room behind it is 9 m deep, and where the plan is drawn the
   * model is drawn too: any closer and the dock's wall would stand between
   * you and the glass at the back of your own room. */
  var ART = 106.5, STAND_OFF = 10;
  function anchor(car) {
    return [car[0] + 9.5 / ART, car[1] - 12.28 / ART, car[2] + 19.55 / ART];
  }

  /* ---- drawing ---------------------------------------------------------------- */
  var PAL = {
    fablift: { floor: '#343a42', wall: '#55606c', ceil: '#262b32', trim: '#4dff7a' },
    fabhead: { floor: '#343a42', wall: '#55606c', ceil: '#262b32', trim: '#d9a521' },
    fablock: { floor: '#30343a', wall: '#434a53', ceil: '#22262c', trim: '#d9a521' }
  };
  var RAIL = '#d9a521', LIT = '#e8f4ff', AMBER = '#ffb43f', RED = '#ff5a4a';
  function Kit(out) {
    var K = {
      quad: function (pts, col, o) { o = o || {}; out.push({ pts: pts, col: col, lit: !!o.lit, bias: o.bias || 0, mat: o.mat }); },
      box: function (x0, y0, z0, x1, y1, z1, c, o) {
        o = o || {};
        var l = !!o.lit, q = { lit: l, mat: o.mat }, k = function (s) { return l ? c : hx(c, s); };
        K.quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], k(1.12), q);
        K.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], k(0.6), q);
        K.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], k(0.85), q);
        K.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], k(0.85), q);
        K.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], k(0.95), q);
        K.quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], k(0.95), q);
      },
      /* A round thing along an axis, `n`-sided. */
      prism: function (axis, c0, c1, r0, r1, a, b, n, c, o) {
        o = o || {};
        var A = [], B = [], i;
        function pt(u, v, w) { return axis === 'y' ? [u, w, v] : axis === 'z' ? [u, v, w] : [w, u, v]; }
        for (i = 0; i < n; i++) {
          var t = (i + 0.5) / n * Math.PI * 2;
          A.push(pt(c0 + Math.cos(t) * r0, c1 + Math.sin(t) * r0, a));
          B.push(pt(c0 + Math.cos(t) * r1, c1 + Math.sin(t) * r1, b));
        }
        for (i = 0; i < n; i++) {
          var j = (i + 1) % n;
          K.quad([A[i], A[j], B[j], B[i]], o.lit ? c : hx(c, 0.75 + 0.3 * Math.abs(Math.cos(i / n * Math.PI * 2))), { lit: o.lit, mat: o.mat });
        }
        if (o.open) return;
        K.quad(A, o.lit ? c : hx(c, 0.9), { lit: o.lit, mat: o.mat });
        K.quad(B, o.cap || (o.lit ? c : hx(c, 1.1)), { lit: o.lit || o.capLit, mat: o.mat });
      },
      rail: function (axis, u, v, a, b) { K.prism(axis, u, v, 0.045, 0.045, a, b, 5, RAIL, { open: true, mat: 'pipe' }); },
      /* The deck's stroke letters (dressing.js FONT) on a wall: `P` takes
       * (along, up, out). '^' and 'v' are arrows. */
      text: function (P, s, u, v, h, col) {
        var D = global.Dressing, F = D && D.FONT;
        if (!F) return;
        var cw = h * 0.95, k = h / 6, x = u - (s.length * cw - h * 0.28) / 2;
        s.split('').forEach(function (ch) {
          var g = ch === 'v' ? '2,6 2,0|0,2 2,0 4,2' : F[ch];
          if (g) g.split('|').forEach(function (line) {
            var p = line.split(' ').map(function (q) { var e = q.split(','); return [x + e[0] * k * 0.68, v + e[1] * k]; });
            for (var j = 0; j + 1 < p.length; j++) {
              var du = p[j + 1][0] - p[j][0], dv = p[j + 1][1] - p[j][1], L = Math.hypot(du, dv) || 1, t = h * 0.05;
              var nu = -dv / L * t, nv = du / L * t;
              K.quad([P(p[j][0] + nu, p[j][1] + nv, 0.03), P(p[j + 1][0] + nu, p[j + 1][1] + nv, 0.03),
                      P(p[j + 1][0] - nu, p[j + 1][1] - nv, 0.03), P(p[j][0] - nu, p[j][1] - nv, 0.03)], col, { lit: true, bias: -0.05 });
            }
          });
          x += cw;
        });
      }
    };
    return K;
  }
  /* A wall as you face it from inside: (along it, up, out into the room). */
  function facingWall(r, side) {
    if (side === 'x0') return function (u, v, d) { return [r.x0 + d, v, u]; };
    if (side === 'x1') return function (u, v, d) { return [r.x1 - d, v, -u]; };
    if (side === 'z1') return function (u, v, d) { return [u, v, r.z1 - d]; };
    return function (u, v, d) { return [-u, v, r.z0 + d]; };
  }

  /* A room's six faces, in plates, less the openings in them; and a rim
   * round each opening, which is also what you take hold of. */
  function shell(plan, r, K) {
    var pal = PAL[r.kind];
    ['x', 'y', 'z'].forEach(function (axis) {
      [0, 1].forEach(function (end) {
        var at = r[axis + end], U = AXES[axis][0], V = AXES[axis][1], into = end ? -1 : 1;
        var holes = plan.ways.filter(function (d) { return d.axis === axis && Math.abs(d.at - at) < 1e-6 && (d.a === r.id || d.b === r.id); })
          .map(function (d) { return [d[U + '0'], d[U + '1'], d[V + '0'], d[V + '1']]; });
        if (r.window && axis === 'z' && !end) holes.push([r.window.x0, r.window.x1, r.window.y0, r.window.y1]);
        function cuts(lo, hi, k) {
          var c = [lo, hi];
          for (var t = Math.ceil(lo / TILE + 0.001) * TILE; t < hi - 0.001; t += TILE) c.push(t);
          holes.forEach(function (h) { c.push(h[k], h[k + 1]); });
          return c.filter(function (v) { return v >= lo - 1e-6 && v <= hi + 1e-6; }).sort(function (a, b) { return a - b; })
            .filter(function (v, i, s) { return !i || v - s[i - 1] > 1e-6; });
        }
        function pt(u, v) { var p = {}; p[axis] = at + into * 0.006; p[U] = u; p[V] = v; return [p.x, p.y, p.z]; }
        var us = cuts(r[U + '0'], r[U + '1'], 0), vs = cuts(r[V + '0'], r[V + '1'], 2);
        var base = axis === 'y' ? (end ? pal.ceil : pal.floor) : pal.wall;
        for (var i = 0; i + 1 < us.length; i++) for (var j = 0; j + 1 < vs.length; j++) {
          var uc = (us[i] + us[i + 1]) / 2, vc = (vs[j] + vs[j + 1]) / 2;
          if (holes.some(function (h) { return uc > h[0] && uc < h[1] && vc > h[2] && vc < h[3]; })) continue;
          K.quad([pt(us[i], vs[j]), pt(us[i + 1], vs[j]), pt(us[i + 1], vs[j + 1]), pt(us[i], vs[j + 1])],
                 hx(base, 0.93 + 0.12 * (((i * 7 + j * 13 + r.id.length * 5) % 5) / 4)));
        }
        holes.forEach(function (h) {
          var t = 0.09, d0 = Math.min(at, at + into * 0.05), d1 = Math.max(at, at + into * 0.05);
          function bar(u0, u1, v0, v1) {
            var a = {}, b = {};
            a[axis] = d0; b[axis] = d1; a[U] = u0; b[U] = u1; a[V] = v0; b[V] = v1;
            K.box(a.x, a.y, a.z, b.x, b.y, b.z, RAIL, { mat: 'paint' });
          }
          bar(h[0] - t, h[1] + t, h[2] - t, h[2]); bar(h[0] - t, h[1] + t, h[3], h[3] + t);
          bar(h[0] - t, h[0], h[2], h[3]); bar(h[1], h[1] + t, h[2], h[3]);
        });
      });
    });
  }

  /* What stands in each kind of room: drawn, and `solid` where a body has
   * to go round it. */
  var FIT = {
    fabhead: function (r, K, solid) {
      K.box(-3.5, 3.94, 2, 3, 4, 2.25, LIT, { lit: true });
      K.box(-3.5, 3.94, 6, 3, 4, 6.25, LIT, { lit: true });
      K.text(facingWall(r, 'z1'), '^ FABS', 0, 2.95, 0.5, AMBER);
      /* The weight is that way: over the lift, and in the red the lifts'
       * own down buttons are. */
      K.text(facingWall(r, 'x1'), 'v WEIGHT', -4.5, 2.8, 0.34, RED);
      [0.55, 3.4].forEach(function (y) { K.rail('x', y, 0.12, -4.6, 3.6); });
      K.rail('z', -4.88, 2.9, 0.3, 2.4); K.rail('z', -4.88, 2.9, 6.6, 8.8);
      K.rail('z', 3.88, 1.1, 0.3, 2.9); K.rail('z', 3.88, 1.1, 6.2, 8.8);
      solid(-4.9, 0, 7.2, -4.2, 1.1, 8.8); K.box(-4.9, 0, 7.2, -4.2, 1.1, 8.8, '#3f5560', { mat: 'paint' });
      solid(3.3, 0, 0.4, 3.9, 1.9, 2.4); K.box(3.3, 0, 0.4, 3.9, 1.9, 2.4, '#3d5566', { mat: 'paint' });
      for (var i = 0; i < 5; i++) K.box(-3.6 + i * 1.4, 0.02, 0.35, -2.7 + i * 1.4, 0.06, 0.5, AMBER, { lit: true });
      /* The window's mullions. */
      [-1.7, 0.7].forEach(function (x) { K.box(x - 0.04, 0.9, -0.03, x + 0.04, 3.1, 0.03, '#2b2f33', { mat: 'paint' }); });
    },
    fablift: function (r, K) {
      K.box(4.6, 2.94, 3.6, 6.4, 3, 5.4, LIT, { lit: true });
      K.rail('z', 6.85, 0.95, 3.2, 5.8); K.rail('z', 6.85, 2.2, 3.2, 5.8);
      K.rail('x', 0.95, 3.15, 4.4, 6.8); K.rail('x', 0.95, 5.85, 4.4, 6.8);
      /* The panel: up is green and down is red, as on every lift. */
      K.box(6.93, 1.1, 4.2, 6.97, 2.0, 4.8, '#14181d', { mat: 'plain' });
      K.box(6.9, 1.72, 4.38, 6.93, 1.88, 4.62, '#4dff7a', { lit: true });
      K.box(6.9, 1.24, 4.38, 6.93, 1.4, 4.62, RED, { lit: true });
      K.text(facingWall(r, 'x0'), 'v', 3.32, 1.3, 0.3, RED);
    },
    fablock: function (r, K) {
      K.box(-7.6, 3.14, 3.4, -6.4, 3.2, 5.6, LIT, { lit: true });
      K.text(facingWall(r, 'x0'), 'v BERTH', 4.5, 2.5, 0.34, AMBER);
      K.box(-8.98, 0.1, 3.4, -8.9, 2.3, 5.6, '#14181d', { mat: 'plain' });
      [3.3, 5.6].forEach(function (z) { K.box(-8.96, 0.1, z, -8.86, 2.4, z + 0.12, RAIL, { lit: true }); });
      K.rail('x', 1.1, 2.62, -8.8, -5.3); K.rail('x', 1.1, 6.38, -8.8, -5.3);
    }
  };
  function furnish(plan) {
    plan.dress = {};
    plan.cells.forEach(function (r) {
      var q = plan.dress[r.id] = [], K = Kit(q);
      shell(plan, r, K);
      if (FIT[r.kind]) FIT[r.kind](r, K, function (x0, y0, z0, x1, y1, z1) {
        plan.solids[r.id].push({ x0: x0, y0: y0, z0: z0, x1: x1, y1: y1, z1: z1 });
      }, plan);
    });
    /* For the people who walk it: what stands on their floor, as walk.js
     * keeps furniture. */
    plan.rooms.forEach(function (r) {
      plan.solids[r.id].forEach(function (b) {
        if (b.y0 > 1.9) return;
        plan.items.push({ kind: 'prop', prop: true, silent: true, cell: r.id, counter: [b.x0, b.z0, b.x1, b.z1], x: (b.x0 + b.x1) / 2, y: 1, z: (b.z0 + b.z1) / 2, label: '' });
      });
    });
  }
  /* The whole floor as one mesh (walk.js quadsToMesh), and its window as
   * another, drawn depth-only for the world to be seen through. */
  function meshFor(plan) {
    if (!plan._mesh) {
      var all = [];
      plan.cells.forEach(function (r) { all = all.concat(plan.dress[r.id]); });
      plan._mesh = global.Walk.quadsToMesh(all);
    }
    return plan._mesh;
  }
  function panesFor(plan) {
    if (plan._panes === undefined) {
      var m = { v: [], f: [], c: [] };
      plan.cells.forEach(function (r) {
        var g = r.window, n = m.v.length;
        if (!g) return;
        m.v.push([g.x0, g.y0, r.z0], [g.x1, g.y0, r.z0], [g.x1, g.y1, r.z0], [g.x0, g.y1, r.z0]);
        m.f.push([n, n + 1, n + 2], [n, n + 2, n + 3]); m.c.push('#000000', '#000000');
      });
      plan._panes = m.f.length ? m : null;
    }
    return plan._panes;
  }
  /* What moves: the leaves of the sliding doors. Two that part from the
   * middle, a hazard band and a lamp down the meeting edge, as walk.js's. */
  function liveQuads(plan) {
    var out = [], K = Kit(out);
    plan.ways.forEach(function (d) {
      if (!d.slide || d.open >= 0.999) return;
      var U = d.axis === 'x' ? 'z' : 'x', g0 = d[U + '0'], g1 = d[U + '1'], vis = (g1 - g0) / 2 * (1 - d.open);
      [[g0, g0 + vis, 1], [g1 - vis, g1, -1]].forEach(function (l) {
        function slab(u0, u1, y0, y1, t, c, lit) {
          if (U === 'z') K.box(d.at - t, y0, u0, d.at + t, y1, u1, c, { lit: lit, mat: 'paint' });
          else K.box(u0, y0, d.at - t, u1, y1, d.at + t, c, { lit: lit, mat: 'paint' });
        }
        slab(l[0], l[1], d.y0, d.y1, 0.07, '#3a4048');
        slab(l[0], l[1], d.y0 + 1, d.y0 + 1.22, 0.075, RAIL);
        var e = l[2] > 0 ? l[1] - 0.1 : l[0];
        if (vis > 0.1) slab(e, e + 0.1, d.y0 + 0.2, d.y1 - 0.2, 0.08, d.shut ? RED : '#4dff7a', true);
      });
    });
    return out;
  }
  function liveMesh(plan) {
    if (!plan._live) plan._live = global.Walk.quadsToMesh(liveQuads(plan));
    return plan._live.f.length ? plan._live : null;
  }
  /* For the painter, where there is no GPU: the room you are in and what
   * its openings open on. */
  function quadsNear(plan, w) {
    var here = cellAt(plan, w.x, w.y, w.z), show = {}, q = [];
    if (here) show[here.id] = true;
    plan.ways.forEach(function (d) {
      if (!here || (d.slide && d.open < 0.02)) return;
      if (d.a === here.id) show[d.b] = true;
      if (d.b === here.id) show[d.a] = true;
    });
    Object.keys(show).forEach(function (id) { q = q.concat(plan.dress[id]); });
    return q.concat(liveQuads(plan));
  }

  var FabFloor = {
    layout: layout, start: start, step: step, look: look, facing: facing, settle: settle, updateDoors: updateDoors,
    free: free, cellAt: cellAt, nearest: nearest, meshFor: meshFor, panesFor: panesFor, liveMesh: liveMesh, quadsNear: quadsNear,
    anchor: anchor, STAND_OFF: STAND_OFF, RIDE_S: RIDE_S, RIDE_IN: RIDE_IN, rideAt: rideAt, runKm: runKm, realSeconds: realSeconds,
    EYE: EYE, BODY: BODY, REACH: REACH, PUSH_V: PUSH_V, HURRY_V: HURRY_V, PADDLE_V: PADDLE_V
  };
  global.FabFloor = FabFloor;
  if (typeof module !== 'undefined' && module.exports) module.exports = FabFloor;
})(typeof window !== 'undefined' ? window : globalThis);
