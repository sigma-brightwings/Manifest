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
 * X to stop, and R and F for the suit's own jets, up and down (walk.js). Indoors there is always something to push on, so:
 *   within reach of a wall you push off it, up to PUSH_V;
 *   out in the middle you can only fan the air, slowly (PADDLE_V), which is
 *     what makes it impossible to be stuck in mid-air;
 *   what speed you have you keep, all but what the air takes;
 *   letting go of the keys by a wall, you steady yourself on it.
 *
 * WEIGHT, FROM NONE UP HERE TO A WHOLE G AT THE BERTHS. It grows in step with
 * how far you are from the hub, which is what a turning station would give
 * (w = omega^2 r). But nothing here turns. A station turning fast enough for a g at
 * these berths goes round 0.4 to 1 times a minute, and a lift running out
 * along it at 20 m/s is pushed sideways by 2 omega v: 0.2 to 0.45 g, more
 * than your weight for the top fifth to two fifths of the ride. You would
 * slide into the wall. So the weight is made by the decks at the berth end, as every
 * deck's in the game is (sim.js DECK_G), it thins toward the hub, and there
 * is no sideways push to hide. It is also what you can see: the hull stands
 * still outside the window, and ships come in to a dock that is not going
 * round. Ships in the shaft feel the same (sim.js stationWeight). */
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
  var RINGS = { s: 2, m: 3, l: 4 }, HATCH = 1.8;
  /* What is off the trunk, from the way in: over it, under it, and to
   * either side. What a wafer goes through is all there by the second ring. */
  var WORK = [
    { up: ['stores', 'Stores'], down: ['pack', 'Pack and store'], east: ['test', 'Test'], west: ['control', 'Control room'] },
    { up: ['expose', 'Expose'], down: ['crystal', 'Crystal'], east: ['etch', 'Etch'], west: ['film', 'Film'] },
    { up: ['expose', 'Expose'], down: ['chill', 'Chillers'], east: ['slice', 'Slice and polish'], west: ['film', 'Film'] },
    { up: ['lab', 'Lab'], down: ['crystal', 'Crystal'], east: ['etch', 'Etch'], west: ['rest', 'Rest room'] }
  ];
  var SIDES = [
    { id: 'up', axis: 'y', at: 5, x0: -4.5, x1: 4.5, y0: 5, y1: 13, cx: 0, cy: 9 },
    { id: 'down', axis: 'y', at: 0, x0: -4.5, x1: 4.5, y0: -8, y1: 0, cx: 0, cy: -4 },
    { id: 'east', axis: 'x', at: 2.5, x0: 2.5, x1: 11.5, y0: 0, y1: 5, cx: 7, cy: 2.5 },
    { id: 'west', axis: 'x', at: -2.5, x0: -11.5, x1: -2.5, y0: 0, y1: 5, cx: -7, cy: 2.5 }
  ];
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

    /* THE WAY IN. Dust is what a fab is afraid of, so you change and are
     * blown down before you are let near anything. */
    var gown = room('gown', 'fabgown', -4, 4, 0, 3.6, 9, 15, 'Gowning');
    var shower = room('shower', 'fabshower', -1.3, 1.3, 0, 2.6, 15, 18, 'Air shower');
    way(head, gown, 'z', 9, 0, 1.2, 1.8, 2.4, { slide: true, id: 'gown' });
    way(gown, shower, 'z', 15, 0, 1.1, 1.6, 2.2, { slide: true, id: 'shower' });

    /* THE TRUNK, and off it on all four sides the rooms of the work, a
     * ring of four every 16 m: a room is never more than one hatch from
     * the trunk. Neighbours of a kind are joined by a service way too, so
     * no workroom has only one way out of it. A bigger fab has more rings,
     * not bigger rooms: two, three or four. */
    var n = (RINGS[opts.size] || RINGS.m), end = 18 + n * 16;
    var trunk = room('trunk', 'fabtrunk', -2.5, 2.5, 0, 5, 18, end, 'The trunk');
    way(shower, trunk, 'z', 18, 0, 1.1, 1.6, 2.2, { slide: true, id: 'trunk' });
    var before = null;
    WORK.slice(0, n).forEach(function (ring, k) {
      var z0 = 20 + k * 16, z1 = z0 + 12, m = z0 + 6, now = {};
      SIDES.forEach(function (sd) {
        var q = ring[sd.id], c = room(q[0] + (k || ''), 'fab' + q[0], sd.x0, sd.x1, sd.y0, sd.y1, z0, z1, q[1]);
        now[sd.id] = c;
        way(trunk, c, sd.axis, sd.at, sd.axis === 'y' ? 0 : 2.5, m, HATCH, HATCH, { hatch: true });
        if (!before) return;
        var pass = room('way-' + sd.id + k, 'fabpass', sd.cx - 0.7, sd.cx + 0.7, sd.cy - 0.7, sd.cy + 0.7, z0 - 4, z0, 'Service way');
        way(before[sd.id], pass, 'z', z0 - 4, sd.cx, sd.cy, 1.1, 1.1, { hatch: true });
        way(pass, c, 'z', z0, sd.cx, sd.cy, 1.1, 1.1, { hatch: true });
      });
      before = now;
    });
    /* Glass between two rooms, and glass onto where only machines go. */
    var views = [
      { rooms: ['trunk', 'control'], axis: 'x', at: -2.5, rect: [1.6, 3.5, 21, 24.6] },
      { rooms: ['trunk'], axis: 'z', at: end, rect: [-1.3, 1.3, 1.4, 3.6] },
      { rooms: ['pack'], axis: 'y', at: -8, rect: [-1.2, 1.2, 24.8, 27.2], goods: true }
    ];
    item('fablift', lift, 6.7, 1.5, 4.5, '\u25BC  Crew lift  \u00b7  down to the berths', { aim: true });
    var ctl = null;
    cells.forEach(function (c) { if (c.kind === 'fabcontrol') ctl = c; });
    item('fabconsole', ctl, ctl.x0 + 5.1, 1.4, ctl.z0 + 4.05, 'The fab\u2019s console', { labelY: 2.1 });
    item('fablock', lock, -8.7, 1.5, 4.5, '\u25BC  The heavy berth');

    var plan = {
      portId: portId, fab: true, float: true, livery: opts.livery || 'civ', size: opts.size || 'm',
      cells: cells, ways: ways, views: views, items: items, solids: {}, posts: [], n: n, end: end,
      /* A line down the trunk to haul yourself along. Without it the middle
       * of the longest way in the place is out of reach of every wall, and
       * the middle is where everybody goes. Not in anybody's way: you can
       * be where it is. */
      grips: [{ cell: 'trunk', x0: -0.03, x1: 0.03, y0: 1.9, y1: 1.96, z0: 18.6, z1: end - 0.6 }],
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
    plan.solids[c.id].concat(plan.grips.filter(function (g) { return g.cell === c.id; })).forEach(function (b) {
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
      for (i = 0; i < 3; i++) if (i !== 1 || !(keys.r || keys.f)) v[i] *= kd;    // not the way the jets are taking you
    }
    /* In pieces shorter than half a body, an axis at a time: into a wall at
     * an angle you slide along it, and no frame is long enough to be on the
     * other side of one. */
    /* The suit's jets (walk.js): the spacewalk's push, wherever you are, a
     * wall in reach or not. A hand on something is a chance to fill up. */
    var W = global.Walk, jets = (keys.r ? 1 : 0) - (keys.f ? 1 : 0);
    w.jetting = false; w.jetWhy = '';
    if (W && W.burn) {
      if (jets) { v[1] += jets * W.burn(w, W.JET_FLOAT, dt) * dt; if (!w.jetting) w.jetWhy = 'dry'; }
      else if (hand) W.refill(w, dt);
    }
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
  /* IN THE CREW LIFT, where there is some weight (`g`, in g; under nothing
   * for a moment as the car brakes for the hub). You stand while there is
   * enough to stand on, and your feet grip only as hard as you press on them.
   * No jumping: nowhere else in the game has it. The suit's jets (R) lift you
   * here as they do on any deck, for the gas your weight costs. With
   * next to no weight it is the floating of upstairs, let fall gently. */
  var G0 = 9.81, FAINT = 0.005, GRIP = 0.9, WALK_V = 1.7, RISE_V = 1.2;
  function ride(w, keys, dt, g) {
    keys = keys || {};
    dt = Math.max(0, Math.min(0.1, dt || 0));
    if (g < FAINT) {
      w.vy = (w.vy || 0) - G0 * g * dt;
      step(w, keys, dt);
      w.near = null;
      return w;
    }
    if (keys.arrowleft) w.yaw -= TURN * dt;
    if (keys.arrowright) w.yaw += TURN * dt;
    if (keys.arrowup) look(w, 0, TURN * 0.6 * dt);
    if (keys.arrowdown) look(w, 0, -TURN * 0.6 * dt);
    var c = cellAt(w.plan, w.x, w.y, w.z), foot = (c ? c.y0 : 0) + EYE;
    var vx = w.vx || 0, vy = w.vy || 0, vz = w.vz || 0, on = w.y <= foot + 0.01 && vy <= 0.01;
    var f = (keys.w ? 1 : 0) - (keys.s ? 1 : 0), r = (keys.d ? 1 : 0) - (keys.a ? 1 : 0), L = Math.hypot(f, r) || 1;
    var sy = Math.sin(w.yaw), cy = Math.cos(w.yaw), tx = (sy * f + cy * r) / L * WALK_V, tz = (cy * f - sy * r) / L * WALK_V;
    /* The suit's jets, for as long as they are worth more than you weigh. */
    var W = global.Walk;
    w.jetting = false; w.jetWhy = '';
    if (W && W.burn) {
      if (keys.r) {
        vy += W.burn(w, Math.max(0, Math.min(G0 * g + W.JET_UP, G0 * g + (W.JET_TOP - vy) / Math.max(dt, 1e-6))), dt) * dt;
        if (w.jetting) on = false; else w.jetWhy = 'dry';
      } else if (on) W.refill(w, dt);
    }
    /* Off the floor you keep what way you have: there is nothing to turn on. */
    if (on) {
      var ax = tx - vx, az = tz - vz, A = Math.hypot(ax, az), most = GRIP * G0 * g * dt, k = A > most ? most / A : 1;
      vx += ax * k; vz += az * k;
      vy = 0;
      w.y = Math.min(foot, w.y + RISE_V * dt);
    } else vy -= G0 * g * dt;
    if (free(w.plan, w.x + vx * dt, w.y, w.z)) w.x += vx * dt; else vx = 0;
    if (free(w.plan, w.x, w.y, w.z + vz * dt)) w.z += vz * dt; else vz = 0;
    if (!on) {
      var y = w.y + vy * dt;
      if (vy < 0 && y <= foot && w.y >= foot) { w.y = foot; vy = 0; }
      else if (free(w.plan, w.x, y, w.z)) w.y = y;
      else vy *= -BUMP;
    }
    w.vx = vx; w.vy = vy; w.vz = vz;
    settle(w);
    w.near = null;
    return w;
  }
  /* The rest of the game stands a walker on a floor `dy` up and puts the
   * eye over it (render.js buildWalker): the floor that puts it here. */
  function settle(w) {
    var W = global.Walk;
    w.gait = 0;
    w.hop = 0; w.hopV = 0;          // your height here is w.y, and all of it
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
   * the fastest there are, is two and a quarter. Nobody wants to stand in a
   * box that long, and a lift that hurried without a word would make a lie of
   * the distance. So the ride is RIDE_S long whatever the distance, and says
   * so: the panel shows the true height, and the time it would have taken,
   * and the run is simply shown speeded up.
   *
   * It starts and stops at LIFT_A at the berths, where there is weight to
   * hold you down, and at HUB_A at the hub, where there is not: at the
   * berths' rate the car would brake out from under you up there. */
  var RIDE_S = 7, RIDE_IN = 0.6, LIFT_V = 20, LIFT_A = 1.2, HUB_A = 0.5;
  /* `run`: km from the berths' deck to the hub, `r` the station's radius. */
  function runKm(r) { return 69.5 / 106.5 * r; }
  function topSpeed(km) { return Math.min(LIFT_V, Math.sqrt(2000 * km / (1 / LIFT_A + 1 / HUB_A))); }
  function realSeconds(km) { var v = topSpeed(km); return 1000 * km / v + v / 2 * (1 / LIFT_A + 1 / HUB_A); }
  /* What your feet feel, in g, `h` of the way up from the berths (0) to the
   * hub (1): the weight there, and the car's own starting and stopping, which
   * presses up on you by the berths and drops away from you by the hub,
   * whichever way it is going. */
  function weightAt(h) { return 1 - Math.max(0, Math.min(1, h)); }
  function feltAt(km, h) {
    var v = topSpeed(km), m = 1000 * km;
    function push(d, a) { var z = v * v / (2 * a); return a / G0 * Math.max(0, Math.min(1, d / (0.15 * z), (z - d) / (0.15 * z))); }
    return weightAt(h) + push(h * m, LIFT_A) - push((1 - h) * m, HUB_A);
  }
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
    fablock: { floor: '#30343a', wall: '#434a53', ceil: '#22262c', trim: '#d9a521' },
    /* Pale where it has to be clean, amber where the wafers are exposed
     * (they are blind to it, as film is to a darkroom's lamp), dark where
     * nothing but pipes has to be looked after. */
    fabgown: { floor: '#4a5158', wall: '#9aa6ae', ceil: '#7a868e', trim: '#9fe3ff' },
    fabshower: { floor: '#4a5158', wall: '#aab4ba', ceil: '#8a969e', trim: '#9fe3ff' },
    fabtrunk: { floor: '#7b868d', wall: '#a3adb2', ceil: '#8c979d', trim: '#ffb43f' },
    fabpack: { floor: '#4b5157', wall: '#8f999e', ceil: '#6f7a80', trim: '#d9a521' },
    fabtest: { floor: '#4b5157', wall: '#98a3a8', ceil: '#7a868e', trim: '#5aff9c' },
    fabcontrol: { floor: '#262b33', wall: '#5c6670', ceil: '#3a424b', trim: '#3ff0ff' },
    fabstores: { floor: '#4b5157', wall: '#8f999e', ceil: '#6f7a80', trim: '#9fc7d2' },
    fabexpose: { floor: '#5a4426', wall: '#a8813f', ceil: '#7d5d2c', trim: '#ffb43f' },
    fabetch: { floor: '#4a4658', wall: '#8d8aa0', ceil: '#6a6780', trim: '#b06bff' },
    fabfilm: { floor: '#514a46', wall: '#a09a94', ceil: '#78716b', trim: '#ff9f5a' },
    fabcrystal: { floor: '#4b5157', wall: '#97a1a6', ceil: '#747f85', trim: '#ff7a3c' },
    fabslice: { floor: '#4b5157', wall: '#97a1a6', ceil: '#747f85', trim: '#3ff0ff' },
    fabchill: { floor: '#33363a', wall: '#4b4d4c', ceil: '#1d2023', trim: '#3ff0ff' },
    fablab: { floor: '#4b5157', wall: '#98a3a8', ceil: '#7a868e', trim: '#5aff9c' },
    fabrest: { floor: '#3a3631', wall: '#5a5248', ceil: '#2a2622', trim: '#ff9f5a' },
    fabpass: { floor: '#26282a', wall: '#34383b', ceil: '#1b1e20', trim: '#6e3b24' }
  };
  /* WHOSE FAB IT IS: the port's own colours (walk.js FACTION_PAL), laid over
   * these. Not all the way, because here a colour also says what a room is
   * for: the rooms of the way in go most of it, the workrooms half, and the
   * exposing rooms hardly at all, since they are amber for the wafers' sake
   * and not for anybody's flag. The rails stay yellow: that is safety. */
  function palOf(plan, kind) {
    var base = PAL[kind], F = global.Walk && global.Walk.FACTION_PAL, f = F && F[plan.livery];
    if (!f) return base;
    var k = kind === 'fabexpose' ? 0.18 : SHORT[kind] ? 0.55 : 0.8, o = {};
    ['floor', 'wall', 'ceil'].forEach(function (s) { o[s] = mix(base[s], f[s], k); });
    o.trim = SHORT[kind] ? mix(base.trim, f.trim, 0.45) : f.trim;
    return o;
  }
  function mix(a, b, k) {
    var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    return '#' + [16, 8, 0].map(function (s) { return ('0' + Math.round(((x >> s) & 255) * (1 - k) + ((y >> s) & 255) * k).toString(16)).slice(-2); }).join('');
  }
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
    var pal = palOf(plan, r.kind);
    ['x', 'y', 'z'].forEach(function (axis) {
      [0, 1].forEach(function (end) {
        var at = r[axis + end], U = AXES[axis][0], V = AXES[axis][1], into = end ? -1 : 1;
        var holes = plan.ways.filter(function (d) { return d.axis === axis && Math.abs(d.at - at) < 1e-6 && (d.a === r.id || d.b === r.id); })
          .map(function (d) { return [d[U + '0'], d[U + '1'], d[V + '0'], d[V + '1']]; });
        plan.views.forEach(function (g) { if (g.axis === axis && Math.abs(g.at - at) < 1e-6 && g.rooms.indexOf(r.id) >= 0) holes.push(g.rect); });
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
            K.box(a.x, a.y, a.z, b.x, b.y, b.z, r.kind === 'fabpass' ? '#8a5a2a' : RAIL, { mat: 'paint' });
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
      /* What you weigh, on a weight and a spring (carGauge): no weight at
       * the top of it, a whole g at the lower line. */
      var P = facingWall(r, 'x0');
      K.box(4, 0.86, 5.5, 4.03, 2.2, 5.98, '#14181d', { mat: 'plain' });
      [0, 0.25, 0.5, 0.75, 1].forEach(function (g) {
        var y = GAUGE_Y - GAUGE_L * g, n = g % 1 ? 0.05 : 0.1;
        K.box(4.03, y - 0.008, 5.87 - n, 4.036, y + 0.008, 5.87, LIT, { lit: true });
      });
      K.text(P, '0', 5.92, GAUGE_Y - 0.04, 0.08, LIT); K.text(P, '1', 5.92, GAUGE_Y - GAUGE_L - 0.04, 0.08, LIT);
      K.text(P, 'G', 5.65, 0.91, 0.12, LIT);
      K.rail('z', 5.5, 2.92, 3.3, 5.7);
    },
    fablock: function (r, K) {
      K.box(-7.6, 3.14, 3.4, -6.4, 3.2, 5.6, LIT, { lit: true });
      K.text(facingWall(r, 'x0'), 'v BERTH', 4.5, 2.5, 0.34, AMBER);
      K.box(-8.98, 0.1, 3.4, -8.9, 2.3, 5.6, '#14181d', { mat: 'plain' });
      [3.3, 5.6].forEach(function (z) { K.box(-8.96, 0.1, z, -8.86, 2.4, z + 0.12, RAIL, { lit: true }); });
      K.rail('x', 1.1, 2.62, -8.8, -5.3); K.rail('x', 1.1, 6.38, -8.8, -5.3);
    },
    fabgown: function (r, K, solid) {
      K.box(-3, 3.54, 11.8, 3, 3.6, 12.1, LIT, { lit: true });
      for (var i = 0; i < 9; i++) [-1, 1].forEach(function (s) {
        var a = s < 0 ? r.x0 + 0.03 : r.x1 - 0.53, z = 9.5 + i * 0.56, f = s < 0 ? a + 0.51 : a - 0.01;
        K.box(a, 0, z, a + 0.5, 2, z + 0.52, i % 4 === 1 ? '#9aa6ae' : '#c4ccd0', { mat: 'paint' });
        K.quad([[f, 0.95, z + 0.38], [f, 0.95, z + 0.43], [f, 1.15, z + 0.43], [f, 1.15, z + 0.38]], '#5b6068');
      });
      solid(r.x0, 0, 9.5, r.x0 + 0.53, 2, 14.6); solid(r.x1 - 0.53, 0, 9.5, r.x1, 2, 14.6);
      /* The suits, hung either side of the shower's door. */
      for (i = 0; i < 6; i++) {
        var X = -3.2 + i * 0.5 + (i > 2 ? 4.4 : 0);
        K.box(X - 0.18, 0.9, 14.58, X + 0.18, 2, 14.8, '#e6ebee', { mat: 'cloth' });
        K.prism('y', X, 14.7, 0.13, 0.11, 2.02, 2.28, 6, '#e6ebee');
        K.box(X - 0.1, 2.08, 14.55, X + 0.1, 2.2, 14.6, '#3a4a55');
      }
      K.rail('z', -3.3, 3.1, 9, 15); K.rail('z', 3.3, 3.1, 9, 15);
      K.text(facingWall(r, 'z1'), 'SUIT UP', 0, 2.75, 0.34, r.trim);
    },
    fabshower: function (r, K) {
      for (var i = 0; i < 6; i++) [-1, 1].forEach(function (s) {
        for (var j = 0; j < 4; j++) {
          var X = s * 1.27, z = 15.35 + i * 0.44, y = 0.4 + j * 0.55;
          K.box(Math.min(X, X - s * 0.06), y, z, Math.max(X, X - s * 0.06), y + 0.12, z + 0.12, '#5b6068');
        }
      });
      K.box(-0.3, 2.54, 15.3, 0.3, 2.6, 17.7, '#9fe3ff', { lit: true });
    },
    fabtrunk: function (r, K, solid, plan) {
      var z, k, E = r.z1, wall = palOf(plan, r.kind).wall, dark = parseInt(wall.slice(3, 5), 16) < 110, ink = dark ? '#8fd4ea' : '#1f5f7a', rib = hx(wall, dark ? 1.5 : 1.22);
      /* A rail down each corner, and the line down the middle on its posts. */
      plan.grips.forEach(function (g) {
        K.box(g.x0, g.y0, g.z0, g.x1, g.y1, g.z1, RAIL, { mat: 'pipe' });
        for (z = 22; z < g.z1; z += 8) K.box(-0.025, 0, z, 0.025, g.y0, z + 0.05, '#5b6068', { mat: 'pipe' });
        [g.z0, g.z1 - 0.05].forEach(function (q) { K.box(-0.025, 0, q, 0.025, g.y0, q + 0.05, '#5b6068', { mat: 'pipe' }); });
      });
      [[-2.1, 0.35], [2.1, 0.35], [-2.1, 4.65], [2.1, 4.65]].forEach(function (q) { K.rail('z', q[0], q[1], 18, E); });
      for (z = 18; z < E - 0.5; z += 4) {
        /* Ribs; and lamps between them wherever no hatch is. */
        if ((z - 18) % 16 !== 4 && (z - 18) % 16 !== 8) [-1, 1].forEach(function (s) {
          K.box(s < 0 ? -2.48 : 2.43, 2.3, z + 0.4, s < 0 ? -2.43 : 2.48, 2.45, z + 3.4, AMBER, { lit: true });
        });
        /* None across a hatch, nor across the control room's glass. */
        if (z > 18 && (z - 18) % 16 !== 8) {
          if (z !== 22) K.box(-2.5, 0, z, -2.2, 5, z + 0.22, rib, { mat: 'paint' }); K.box(2.2, 0, z, 2.5, 5, z + 0.22, rib, { mat: 'paint' });
          K.box(-2.2, 4.75, z, 2.2, 5, z + 0.22, rib, { mat: 'paint' }); K.box(-2.2, 0, z, 2.2, 0.25, z + 0.22, rib, { mat: 'paint' });
        }
      }
      /* The wafers' own line, along the head of it (the pods on it move:
       * partsFor) and out through a port at each end; and the services in
       * the floor. Nobody is carried along with a pod, so nobody can be in
       * front of one. */
      solid(1.2, 3.85, 18, 2.05, 5, E);
      [[18.02, 18.1], [E - 0.1, E - 0.02]].forEach(function (q) { K.box(1.2, 3.8, q[0], 2.05, 4.6, q[1], '#0e1013'); });
      K.box(1.35, 4.45, 18, 1.5, 4.55, E, '#5b6068', { mat: 'pipe' }); K.box(1.75, 4.45, 18, 1.9, 4.55, E, '#5b6068', { mat: 'pipe' });
      K.box(-1.9, 0.08, 18, -1.6, 0.2, E, '#3f454c', { mat: 'pipe' }); K.box(-1.5, 0.08, 18, -1.35, 0.18, E, '#8a2a2a', { mat: 'pipe' });
      K.box(-1.25, 0.08, 18, -1.0, 0.2, E, '#3f454c', { mat: 'pipe' });
      /* What is through each hatch: beside it, and for the ones over and
       * under you an arrow, on the walls you see them from. */
      plan.ways.forEach(function (d) {
        if (d.a !== 'trunk' || !d.hatch) return;
        var to = plan.byId[d.b], z = (d.z0 + d.z1) / 2, name = SHORT[to.kind];
        if (d.axis === 'x') { K.text(facingWall(r, d.at > 0 ? 'x1' : 'x0'), name, d.at > 0 ? -z : z, 3.85, 0.42, AMBER); return; }
        [['x1', -1], ['x0', 1]].forEach(function (w) { K.text(facingWall(r, w[0]), (d.at > 0 ? '^ ' : 'v ') + name, w[1] * (z - 2.75), d.at > 0 ? 3.9 : 0.75, 0.26, ink); });
      });
      K.text(facingWall(r, 'z1'), 'MACHINES ONLY', 0, 4.0, 0.34, RED);
      /* Through the glass at the end: the disc's own aisle, no floor and no
       * rails, because nobody goes there. Drawn, not a room. */
      var L = 26, b = 3.2, y0 = -0.7, y1 = 5.7, c = '#22262b';
      K.quad([[-b, y0, E + 0.3], [b, y0, E + 0.3], [b, y0, E + L], [-b, y0, E + L]], '#17191d');
      K.quad([[-b, y1, E + 0.3], [b, y1, E + 0.3], [b, y1, E + L], [-b, y1, E + L]], '#17191d');
      K.quad([[-b, y0, E + 0.3], [-b, y1, E + 0.3], [-b, y1, E + L], [-b, y0, E + L]], c);
      K.quad([[b, y0, E + 0.3], [b, y1, E + 0.3], [b, y1, E + L], [b, y0, E + L]], c);
      K.quad([[-b, y0, E + L], [b, y0, E + L], [b, y1, E + L], [-b, y1, E + L]], '#0e1013');
      for (k = 0; k < 6; k++) [-1, 1].forEach(function (s) {
        var z = E + 1.5 + k * 4, a = s * 3.15, i = s * 1.9;
        K.box(Math.min(a, i), 0.2, z, Math.max(a, i), 4.6, z + 2.6, k % 2 ? '#4b5a68' : '#5b6068', { mat: 'paint' });
        var f = s * 1.88;
        K.quad([[f, 1.4, z + 0.4], [f, 1.4, z + 2.2], [f, 2.6, z + 2.2], [f, 2.6, z + 0.4]], k % 3 === 0 ? '#ffae3a' : k % 3 === 1 ? '#b06bff' : '#3ff0ff', { lit: true });
      });
      K.box(-0.12, 4.9, E + 0.3, 0.12, 5.05, E + L, AMBER, { lit: true });
    },
    fabstores: function (r, K, solid) {
      var y = r.y0, z0 = r.z0;
      for (var k = 0; k < 4; k++) [-1, 1].forEach(function (s) {
        var z = z0 + 0.7 + k * 2.8, a = s < 0 ? -4.2 : 2.7;
        [0, 1.7, 3.4, 5.1].forEach(function (h, i) {
          K.box(a, y + h + 0.1, z, a + 1.5, y + h + 0.2, z + 2.2, '#5b6068', { mat: 'paint' });
          if ((k * 3 + i + s) % 4) K.box(a + 0.15, y + h + 0.2, z + 0.15, a + 1.35, y + h + 1.3, z + 2.05, ['#4a5a3e', '#5a5048', '#3f4a5a', '#7a868e'][(k + i) % 4], { mat: 'paint' });
          else [0, 1].forEach(function (q) { K.prism('y', a + 0.75, z + 0.6 + q, 0.42, 0.42, y + h + 0.2, y + h + 1.4, 8, '#a7803a', { mat: 'paint' }); });
        });
        solid(a, y, z, a + 1.5, y + 6.6, z + 2.2);
      });
    },
    fabpack: function (r, K, solid) {
      var y = r.y0, z0 = r.z0;
      /* Racks of finished chips, in their cases. */
      for (var k = 0; k < 4; k++) [-1, 1].forEach(function (s) {
        var z = z0 + 0.7 + k * 2.8, a = s < 0 ? -4.2 : 2.7, f = s < 0 ? a + 1.51 : a - 0.01;
        for (var i = 0; i < 4; i++) if ((k * 5 + i * 3 + (s > 0 ? 2 : 0)) % 5) {
          var h = y + i * 1.5;
          K.box(a, h + 0.2, z, a + 1.5, h + 1.5, z + 2.2, '#24282d', { mat: 'paint' });
          K.quad([[f, h + 0.4, z + 0.3], [f, h + 0.4, z + 1.9], [f, h + 0.6, z + 1.9], [f, h + 0.6, z + 0.3]], AMBER, { lit: true });
          for (var q = 0; q < 4; q++) K.quad([[f, h + 0.75, z + 0.35 + q * 0.42], [f, h + 0.75, z + 0.65 + q * 0.42], [f, h + 1.35, z + 0.65 + q * 0.42], [f, h + 1.35, z + 0.35 + q * 0.42]], q % 2 ? '#8f7fd0' : '#5fa8c8');
          solid(a, h + 0.2, z, a + 1.5, h + 1.5, z + 2.2);
        }
      });
      /* The goods lift's hatch, in the floor: the load goes down to the
       * cargo hall by the berths from here, in the same car a ship sees in
       * the shaft and on the same clock (freight, below). Barred, so nobody
       * goes with it; under the bars, the top of its shaft. */
      var g0 = z0 + 4.8, g1 = z0 + 7.2, dn = y - PIT, w = '#2a2e34';
      K.quad([[-1.2, dn, g0], [1.2, dn, g0], [1.2, dn, g1], [-1.2, dn, g1]], '#0a0c0e');
      K.quad([[-1.2, dn, g0], [1.2, dn, g0], [1.2, y, g0], [-1.2, y, g0]], w); K.quad([[-1.2, dn, g1], [1.2, dn, g1], [1.2, y, g1], [-1.2, y, g1]], w);
      K.quad([[-1.2, dn, g0], [-1.2, dn, g1], [-1.2, y, g1], [-1.2, y, g0]], hx(w, 1.2)); K.quad([[1.2, dn, g0], [1.2, dn, g1], [1.2, y, g1], [1.2, y, g0]], hx(w, 1.2));
      for (var q2 = 1; q2 < 5; q2++) [-1.19, 1.13].forEach(function (x) { K.box(x, y - q2 * 2.5, z0 + 5.6, x + 0.06, y - q2 * 2.5 + 0.12, z0 + 6.4, AMBER, { lit: true }); });
      for (q2 = -4; q2 <= 4; q2++) K.box(q2 * 0.27 - 0.02, y + 0.05, g0, q2 * 0.27 + 0.02, y + 0.09, g1, RAIL, { mat: 'pipe' });
      for (var n = 0; n < 10; n++) [4.2, 7.5].forEach(function (d) { K.box(-1.5 + n * 0.3, y + 0.02, z0 + d, -1.2 + n * 0.3, y + 0.06, z0 + d + 0.3, n % 2 ? '#1b1e20' : RAIL); });
      K.text(function (u, v, d) { return [u, v, r.z1 - d]; }, 'v GOODS', 0, y + 5.4, 0.42, AMBER);
    },
    fabexpose: function (r, K, solid) {
      var y = r.y0;
      [r.z0 + 1.2, r.z1 - 4.2].forEach(function (z) {
        [-2.5, 2.5].forEach(function (X) {
          K.box(X - 1.1, y + 0.3, z, X + 1.1, y + 3.2, z + 3, '#cfc4ae', { mat: 'paint' });
          K.prism('y', X, z + 1.5, 0.55, 0.35, y + 3.2, y + 5.2, 8, '#6b4a33', { mat: 'paint' });
          K.prism('y', X, z + 1.5, 0.36, 0.36, y + 5.2, y + 5.5, 8, AMBER, { lit: true });
          var f = X < 0 ? -1.39 : 1.39;
          K.quad([[f, y + 1.2, z + 0.4], [f, y + 1.2, z + 2.6], [f, y + 2.5, z + 2.6], [f, y + 2.5, z + 0.4]], '#ffae3a', { lit: true });
          solid(X - 1.1, y, z, X + 1.1, y + 3.2, z + 3); solid(X - 0.45, y + 3.2, z + 1.05, X + 0.45, y + 5.5, z + 1.95);
        });
      });
    },
    fabetch: function (r, K, solid) {
      var y = r.y0;
      /* A hub that hands the wafer round, and five chambers on it. */
      [r.z0 + 3.2, r.z1 - 3.2].forEach(function (z) {
        var X = r.x0 + 5.6;
        K.prism('y', X, z, 0.9, 0.9, y + 0.3, y + 2.4, 6, '#8a939e', { mat: 'paint' });
        solid(X - 0.8, y, z - 0.8, X + 0.8, y + 2.4, z + 0.8);
        for (var i = 0; i < 5; i++) {
          var t = i / 6 * Math.PI * 2 + 3.15, a = X + Math.cos(t) * 1.75, b = z + Math.sin(t) * 1.75;
          K.prism('y', a, b, 0.62, 0.62, y + 0.7, y + 2, 8, '#5b6068', { mat: 'paint' });
          K.prism('y', a, b, 0.4, 0.4, y + 2, y + 2.12, 8, '#b06bff', { lit: true });
          solid(a - 0.5, y, b - 0.5, a + 0.5, y + 2.1, b + 0.5);
        }
      });
    },
    fabfilm: function (r, K, solid) {
      /* Tube furnaces, three high, their mouths to the hatch. */
      for (var k = 0; k < 3; k++) for (var i = 0; i < 3; i++) {
        var z = r.z0 + 2.2 + k * 3.8, h = r.y0 + 0.9 + i * 1.3;
        K.prism('x', h, z, 0.5, 0.5, r.x0 + 1, r.x0 + 5.4, 10, '#a09a94', { mat: 'pipe' });
        K.prism('x', h, z, 0.4, 0.4, r.x0 + 5.4, r.x0 + 5.5, 10, '#ff7a3c', { lit: true });
        solid(r.x0 + 1, h - 0.5, z - 0.5, r.x0 + 5.5, h + 0.5, z + 0.5);
      }
    },
    fabcrystal: function (r, K, solid) {
      var y = r.y0;
      /* A crystal drawn between two heads with the melt held in the middle
       * by nothing but itself, which is why the fab is up here. */
      [r.z0 + 2.4, r.z1 - 2.4].forEach(function (z) {
        [-2.5, 2.5].forEach(function (X) {
          K.box(X - 1, y + 0.2, z - 1, X + 1, y + 0.6, z + 1, '#5b6068', { mat: 'paint' });
          K.box(X - 1, y + 6.2, z - 1, X + 1, y + 6.6, z + 1, '#5b6068', { mat: 'paint' });
          [[-0.9, -0.9], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9]].forEach(function (q) { K.box(X + q[0] - 0.06, y + 0.6, z + q[1] - 0.06, X + q[0] + 0.06, y + 6.2, z + q[1] + 0.06, '#c4ccd0'); });
          K.prism('y', X, z, 0.42, 0.42, y + 0.6, y + 2.9, 10, '#6c7f8f', { mat: 'pipe' });
          K.prism('y', X, z, 0.42, 0.62, y + 2.9, y + 3.4, 10, '#ff7a3c', { lit: true, open: true });
          K.prism('y', X, z, 0.62, 0.42, y + 3.4, y + 3.9, 10, AMBER, { lit: true, open: true });
          K.prism('y', X, z, 0.42, 0.42, y + 3.9, y + 6.2, 10, '#4b5a68', { mat: 'pipe' });
          K.prism('y', X, z, 0.8, 0.8, y + 3.25, y + 3.55, 10, '#a7803a', { open: true, mat: 'pipe' });
          solid(X - 1, y, z - 1, X + 1, y + 6.6, z + 1);
        });
      });
    },
    fabslice: function (r, K, solid) {
      var y = r.y0, x1 = r.x1;
      for (var k = 0; k < 3; k++) {
        var z = r.z0 + 1.4 + k * 3.4;
        K.box(x1 - 4, y + 0.2, z, x1 - 1, y + 1.5, z + 2.2, '#9aa6ae', { mat: 'paint' });
        K.prism('x', y + 2.1, z + 1.1, 0.55, 0.55, x1 - 3.6, x1 - 1.4, 12, '#6c7f8f', { mat: 'pipe' });
        K.box(x1 - 4.02, y + 0.5, z + 0.3, x1 - 4, y + 1.1, z + 1.9, '#3ff0ff', { lit: true });
        solid(x1 - 4, y, z, x1 - 1, y + 2.6, z + 2.2);
      }
    },
    fabtest: bench, fablab: bench,
    fabcontrol: function (r, K, solid) {
      var y = r.y0, x0 = r.x0, z0 = r.z0, i, j;
      for (i = 0; i < 6; i++) {
        var z = z0 + 1.2 + i * 0.95;
        K.box(x0 + 4.6, y + 0.1, z, x0 + 5.6, y + 1.05, z + 0.85, '#3f5560', { mat: 'paint' });
        K.quad([[x0 + 5.1, y + 1.1, z + 0.06], [x0 + 5.1, y + 1.1, z + 0.79], [x0 + 4.85, y + 1.75, z + 0.79], [x0 + 4.85, y + 1.75, z + 0.06]], i % 2 ? '#1c5560' : '#2a7f8c', { lit: true });
        for (j = 0; j < 4; j++) K.box(x0 + 5.2, y + 1.05, z + 0.1 + j * 0.17, x0 + 5.27, y + 1.07, z + 0.2 + j * 0.17, AMBER, { lit: true });
      }
      solid(x0 + 4.6, y, z0 + 1.2, x0 + 5.6, y + 1.1, z0 + 6.9);
      for (i = 0; i < 4; i++) K.box(x0 + 0.1, y + 0.1, z0 + 1 + i * 2.6, x0 + 0.9, y + 2.3, z0 + 3 + i * 2.6, '#23282e', { mat: 'paint' });
      solid(x0, y, z0 + 1, x0 + 0.9, y + 2.3, z0 + 10.8);
      /* The board: how each process is running (its bars: boardMesh). */
      K.box(r.x1 - 5.95, y + 2.45, z0 + 0.05, r.x1 - 1.6, y + 4.35, z0 + 0.12, '#0b2a33', { lit: true });
    },
    fabchill: function (r, K, solid) {
      var y = r.y0;
      for (var k = 0; k < 3; k++) {
        var z = r.z0 + 2 + k * 4;
        [-2.9, 2.9].forEach(function (X) {
          K.prism('z', X, y + 2.4, 1.3, 1.3, z - 1.4, z + 1.4, 10, '#8a939e', { mat: 'pipe' });
          K.box(X - 0.25, y + 3.7, z - 0.25, X + 0.25, r.y1 - 0.3, z + 0.25, '#3f7f94', { mat: 'pipe' });
          solid(X - 1.2, y + 1.2, z - 1.4, X + 1.2, y + 3.6, z + 1.4);
        });
        K.box(-0.9, y + 0.3, z - 0.3, 0.9, y + 0.9, z + 0.3, '#3ff0ff', { lit: true });
        solid(-0.9, y, z - 0.3, 0.9, y + 0.9, z + 0.3);
      }
    },
    fabrest: function (r, K, solid) {
      var y = r.y0, x0 = r.x0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      /* Sleeping bags along the wall, zipped shut, and a table to hold on to. */
      for (var k = 0; k < 4; k++) {
        var z = r.z0 + 0.7 + k * 2.8;
        K.box(x0 + 0.1, y + 0.4, z, x0 + 1.2, y + 2.6, z + 2.2, '#5a2a4a', { mat: 'cloth' });
        K.box(x0 + 1.2, y + 0.5, z + 0.1, x0 + 1.24, y + 2.5, z + 2.1, '#7a1f24', { mat: 'cloth' });
        solid(x0, y + 0.4, z, x0 + 1.24, y + 2.6, z + 2.2);
      }
      K.box(cx - 1, y + 0.7, cz - 1.4, cx + 1, y + 0.8, cz + 1.4, '#5a3a26', { mat: 'wood' });
      K.box(cx - 0.1, y, cz - 0.1, cx + 0.1, y + 0.7, cz + 0.1, '#5b6068');
      solid(cx - 1, y, cz - 1.4, cx + 1, y + 0.8, cz + 1.4);
    },
    fabpass: function (r, K) {
      for (var z = r.z0 + 0.5; z < r.z1; z += 1) K.box(r.x0, r.y0, z, r.x0 + 0.08, r.y1, z + 0.08, '#6e3b24');
      K.rail('z', r.x1 - 0.1, r.y0 + 0.25, r.z0 + 0.2, r.z1 - 0.2);
    }
  };
  /* From the hatch's wall (or the middle, over and under the trunk), from
   * z0, which way they face, what they are doing, and what they are. */
  var W90 = Math.PI / 2;
  var POST = {
    fabgown: [2.6, 3.2, W90, 'work', 'Gowning hand'], fabcontrol: [2.8, 2.2, W90, 'work', 'Fab controller'],
    fabstores: [1.9, 6, W90, 'work', 'Storekeeper'], fabpack: [1.8, 3.4, W90, 'work', 'Packer'], fabtest: [3.4, 4.4, W90, 'stand', 'Test hand'],
    fabexpose: [0.6, 2.7, W90, 'work', 'Mask hand'], fabcrystal: [0.7, 2.4, W90, 'stand', 'Crystal grower'], fabetch: [2.7, 3.2, W90, 'work', 'Etch hand'],
    fabfilm: [2.7, 2.2, W90, 'stand', 'Furnace hand'], fabslice: [4.2, 2.5, W90, 'work', 'Polisher'], fabchill: [0, 4, W90, 'stand', 'Plant hand'],
    fablab: [1.1, 4.4, W90, 'work', 'Lab hand'], fabrest: [2.6, 6, W90, 'stand', 'Off shift']
  };
  function bench(r, K, solid) {
    var y = r.y0;
    for (var k = 0; k < 4; k++) [0, 1].forEach(function (s) {
      var z = r.z0 + 0.9 + k * 2.8, a = r.x0 > 0 ? r.x0 + 4.2 + s * 3 : (s ? 1.9 : -3.6);
      K.box(a, y + 0.2, z, a + 1.7, y + 1.1, z + 1.7, '#9aa6ae', { mat: 'paint' });
      K.box(a + 0.2, y + 1.1, z + 1.1, a + 1.5, y + 1.9, z + 1.3, '#23282e', { mat: 'paint' });
      K.quad([[a + 0.3, y + 1.2, z + 1.09], [a + 1.4, y + 1.2, z + 1.09], [a + 1.4, y + 1.8, z + 1.09], [a + 0.3, y + 1.8, z + 1.09]], k % 3 ? '#1f6b45' : '#5aff9c', { lit: true });
      solid(a, y, z, a + 1.7, y + 1.9, z + 1.7);
    });
  }
  /* What every workroom has: its lamps, a stripe in its own colour round it
   * at the height the rest of the station has one, rails, and its pipes. */
  function workroom(r, K) {
    var y = r.y0, Y = r.y1, cx = (r.x0 + r.x1) / 2, t = y + 2.6 + (r.y1 - r.y0 > 6 ? 1.4 : 1.2), c = r.trim;
    var lamp = r.kind === 'fabexpose' ? '#ffae3a' : r.kind === 'fabrest' ? '#ffd9a0' : '#dfeaf0';
    K.box(cx - 0.15, Y - 0.06, r.z0 + 1, cx + 0.15, Y, r.z0 + 4.2, lamp, { lit: true });
    K.box(cx - 0.15, Y - 0.06, r.z1 - 4.2, cx + 0.15, Y, r.z1 - 1, lamp, { lit: true });
    K.box(r.x0, t, r.z0, r.x1, t + 0.06, r.z0 + 0.03, c, { lit: true }); K.box(r.x0, t, r.z1 - 0.03, r.x1, t + 0.06, r.z1, c, { lit: true });
    K.box(r.x1 - 0.03, t, r.z0, r.x1, t + 0.06, r.z1, c, { lit: true }); K.box(r.x0, t, r.z0, r.x0 + 0.03, t + 0.06, r.z1, c, { lit: true });
    /* The rail by the hatch's wall stops short of the hatch. */
    [r.x0 + 0.2, r.x1 - 0.2].forEach(function (x, e) {
      if (r.y0 === 0 && (e ? r.x0 < 0 : r.x0 > 0)) { K.rail('z', x, y + 1.1, r.z0 + 0.4, r.z0 + 4.9); K.rail('z', x, y + 1.1, r.z1 - 4.9, r.z1 - 0.4); }
      else K.rail('z', x, y + (r.y1 - r.y0 > 6 ? 7.2 : 4.3), r.z0 + 0.4, r.z1 - 0.4);
    });
    K.box(r.x0 + 0.1, Y - 0.4, r.z0, r.x0 + 0.35, Y - 0.15, r.z1, '#3f454c', { mat: 'pipe' });
    K.box(r.x1 - 0.35, Y - 0.4, r.z0, r.x1 - 0.2, Y - 0.25, r.z1, '#8a2a2a', { mat: 'pipe' });
  }
  var SHORT = { fabstores: 'STORES', fabpack: 'PACK', fabtest: 'TEST', fabcontrol: 'CONTROL', fabexpose: 'EXPOSE', fabcrystal: 'CRYSTAL',
                fabetch: 'ETCH', fabfilm: 'FILM', fabslice: 'SLICE', fabchill: 'CHILL', fablab: 'LAB', fabrest: 'REST' };
  function furnish(plan) {
    plan.dress = {};
    plan.cells.forEach(function (r) {
      var q = plan.dress[r.id] = [], K = Kit(q);
      r.trim = palOf(plan, r.kind).trim;
      shell(plan, r, K);
      if (SHORT[r.kind]) workroom(r, K);
      if (FIT[r.kind]) FIT[r.kind](r, K, function (x0, y0, z0, x1, y1, z1) {
        plan.solids[r.id].push({ x0: x0, y0: y0, z0: z0, x1: x1, y1: y1, z1: z1 });
      }, plan);
      /* Where somebody works in it, by its middle: the aisle, clear of the
       * way in, facing the machine. */
      var P = POST[r.kind], out = r.x0 > 0 ? 1 : -1;
      if (P) plan.posts.push({ cell: r.id, x: r.y0 === 0 && r.id !== 'gown' ? (out > 0 ? r.x0 : r.x1) + out * P[0] : P[0], y: r.y0, z: r.z0 + P[1],
                               yaw: (r.y0 === 0 && r.id !== 'gown' ? out : 1) * P[2], act: P[3] || 'work', job: P[4] });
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
  /* ---- WHAT MOVES -------------------------------------------------------------
   * The wafers go about the fab in pods on the line along the trunk's head.
   * One small mesh, drawn wherever each is: the time says where, so they
   * are in the same place after a load as before it. */
  var POD_V = 0.8, POD_GAP = 9, PIT = 12;
  function podsAt(plan, t) {
    var L = plan.end - 18, k = Math.max(1, Math.floor(L / POD_GAP)), gap = L / k, out = [], u = (t * POD_V) % gap;
    if (u < 0) u += gap;
    for (var i = 0; i < k; i++) out.push(18 + u + i * gap);
    return out;
  }
  function podMesh(plan) {
    if (plan._pod) return plan._pod;
    var q = [], K = Kit(q);
    K.box(1.28, 3.92, -0.38, 1.97, 4.42, 0.38, '#c87018', { mat: 'paint' });
    K.box(1.36, 4.02, -0.4, 1.89, 4.32, 0.4, AMBER, { lit: true });
    K.box(1.4, 4.42, -0.1, 1.85, 4.5, 0.1, '#5b6068');
    return (plan._pod = global.Walk.quadsToMesh(q));
  }
  /* THE GOODS CAR, as it is under the bars of the packing room's floor.
   * `freight` is how far down its run it is, 0 to 1, and how long that run
   * is in metres: main.js reads both off the station's own model and clock,
   * so when it is here it is not in the shaft, and the other way about. */
  function carMesh(plan) {
    if (plan._car) return plan._car;
    var q = [], K = Kit(q);
    K.box(-1.15, -2.9, 24.85, 1.15, -2.7, 27.15, '#8b7440', { mat: 'paint' });
    [[-0.95, 25.05], [0.1, 25.05], [-0.95, 26.1], [0.1, 26.1]].forEach(function (c, i) {
      if (i === 2) return;
      K.box(c[0], -2.7, c[1], c[0] + 0.85, -1.7, c[1] + 0.85, i % 2 ? '#24282d' : '#3a3f46', { mat: 'paint' });
      K.box(c[0] + 0.1, -1.7, c[1] + 0.3, c[0] + 0.75, -1.67, c[1] + 0.5, AMBER, { lit: true });
    });
    return (plan._car = global.Walk.quadsToMesh(q));
  }
  function goodsLeaves(plan, open, K) {
    var vis = 1.2 * (1 - open);
    if (vis < 0.01) return;
    K.box(-1.2, -8.14, 24.8, -1.2 + vis, -8.05, 27.2, '#3a4048', { mat: 'paint' }); K.box(1.2 - vis, -8.14, 24.8, 1.2, -8.05, 27.2, '#3a4048', { mat: 'paint' });
    K.box(-1.24 + vis, -8.05, 24.8, -1.2 + vis, -8.03, 27.2, RED, { lit: true }); K.box(1.2 - vis, -8.05, 24.8, 1.24 - vis, -8.03, 27.2, RED, { lit: true });
  }
  /* A bar each for what the fab makes and what it eats, on the control
   * room's board, and where the goods car is, by its hatch. `st` is
   * main.js's fabStatus: rows of { name, fill }, and the car's height. */
  function boardMesh(plan, st) {
    var key = st.rows.map(function (r) { return r.name + Math.round(r.fill * 50); }).join() + '|' + st.car;
    if (plan._board && plan._boardKey === key) return plan._board;
    var q = [], K = Kit(q), c = plan.byId.control, P = facingWall(c, 'z0'), x0 = c.x1 - 1.75;
    st.rows.forEach(function (r, i) {
      var y = 3.9 - i * 0.42, x = x0 - 1.75, L = 2.3 * Math.max(0, Math.min(1, r.fill)), z = c.z0 + 0.13;
      K.text(function (u, v, d) { return P(u, v, d + 0.12); }, r.name, 0.85 - x0, y, 0.18, '#c4f0ff');
      K.box(x - 2.3, y - 0.02, z, x, y + 0.2, z + 0.02, '#123b45', { lit: true });
      if (L > 0.02) K.box(x - L, y - 0.02, z + 0.02, x, y + 0.2, z + 0.04, r.fill < 0.2 ? RED : r.fill < 0.35 ? AMBER : '#4dff7a', { lit: true });
    });
    K.text(function (u, v, d) { return [u, v, plan.byId.pack.z1 - d]; }, st.car, 0, -3.3, 0.3, st.car === 'HERE' ? '#4dff7a' : AMBER);
    plan._boardKey = key;
    return (plan._board = global.Walk.quadsToMesh(q));
  }
  /* THE CAR'S WEIGHT GAUGE AND ITS STRAPS: a weight on a spring, which hangs
   * by what everything in the car weighs, and two loops on the head rail,
   * which hang straight while there is weight and drift when there is none. */
  var GAUGE_Y = 1.85, GAUGE_L = 0.6;
  function carGauge(plan, t) {
    var g = Math.max(-0.1, Math.min(1.2, plan.weight || 0)), q = [], K = Kit(q), y = GAUGE_Y - GAUGE_L * g, z = 5.65, i;
    var top = 2.14, N = 8, x = 4.05;
    for (i = 0; i < N; i++) {
      var a = top + (y + 0.05 - top) * i / N, b = top + (y + 0.05 - top) * (i + 1) / N, s = i % 2 ? 0.05 : -0.05;
      K.quad([[x, a - 0.008, z - s], [x, a + 0.008, z - s], [x, b + 0.008, z + s], [x, b - 0.008, z + s]], '#9aa6ae', { mat: 'pipe' });
    }
    K.box(4.035, y - 0.05, z - 0.08, 4.12, y + 0.05, z + 0.08, RAIL, { mat: 'paint' });
    K.box(4.12, y - 0.008, z - 0.08, 4.125, y + 0.008, z + 0.08, LIT, { lit: true });
    [3.9, 5.1].forEach(function (z0, n) {
      var slack = Math.max(0, 1 - Math.abs(g) * 5), px = 5.5, py = 2.9, pz = z0;
      for (i = 0; i < 4; i++) {
        var lean = slack * (0.45 * (i + 1) * Math.sin(t * 0.5 + n * 2 + i * 0.6)), roll = slack * 0.3 * (i + 1) * Math.cos(t * 0.37 + n + i * 0.5);
        var L = 0.13, nx = px + Math.sin(roll) * L, nz = pz + Math.sin(lean) * L, ny = Math.min(2.94, py - Math.cos(lean) * Math.cos(roll) * L);
        K.quad([[px, py, pz - 0.018], [px, py, pz + 0.018], [nx, ny, nz + 0.018], [nx, ny, nz - 0.018]], '#c4a060', { mat: 'cloth' });
        px = nx; py = ny; pz = nz;
      }
      K.box(px - 0.02, py - 0.05, pz - 0.07, px + 0.02, py, pz + 0.07, '#2b2f33', { mat: 'paint' });
    });
    return global.Walk.quadsToMesh(q);
  }
  /* Everything that moves, as main.js hands it to the card. */
  function partsFor(plan, st, t, dt) {
    var live = liveMesh(plan), out = live ? [{ mesh: live }] : [];
    podsAt(plan, t).forEach(function (z) { out.push({ mesh: podMesh(plan), off: [0, 0, z] }); });
    out.push({ mesh: carGauge(plan, t) });
    if (!st) return out;
    /* The leaves run back while the car stands at the top. */
    var o0 = plan._goods || 0, o = Math.max(0, Math.min(1, o0 + (st.down < 1e-6 ? 1 : -1) * (dt || 0) / 1.2));
    if (o !== o0 || !plan._leaves) { var q = []; goodsLeaves(plan, o, Kit(q)); plan._leaves = q.length ? global.Walk.quadsToMesh(q) : { v: [], f: [] }; plan._goods = o; }
    out.push({ mesh: plan._leaves });
    if (st.down * st.run < PIT - 3) out.push({ mesh: carMesh(plan), off: [0, -8 - st.down * st.run + 1.3, 0] });
    out.push({ mesh: boardMesh(plan, st) });
    return out;
  }

  /* ---- THE PEOPLE WHO WORK THERE ------------------------------------------------
   * A handful, more at a bigger fab, each with a few posts they go round.
   * They hold themselves at a machine by the loops in the floor, and
   * between posts they float as you do: along the trunk on their own side
   * of the line, feet trailing, through the hatches. npc.js draws them,
   * names them and lets you talk to them, as anybody else on a station;
   * how they move is here, because every rule it has for moving is about
   * floors. */
  var STAFF_V = 1.1, HALF = 0.95;       // m/s; m, from the feet to the middle of a body
  function staffScene(plan, opts) {
    var N = global.Npc, key = 'fab|' + opts.seed + '|' + plan.portId, people = [];
    var posts = plan.posts, many = Math.min(posts.length, 2 + plan.n);
    for (var i = 0; i < many; i++) {
      var id = key + '|' + i, mine = [], step = 1 + Math.floor(posts.length / many);
      for (var j = 0; j < 3; j++) mine.push((i * step + j * many) % posts.length);
      var at = posts[mine[0]];
      people.push({ id: id, name: N.nameFrom(id), body: i % 3 === 1 ? 'medic' : 'engineer', liv: plan.livery === 'navy' ? 'navy' : plan.livery === 'syn' ? 'syn' : 'civ',
                    role: 'engineer', staff: at.job, x: at.x, y: at.y, z: at.z, yaw: at.yaw, tilt: 0, adrift: true, gait: 0, sit: 0, lie: 0, work: 0, wait: 0,
                    phase: i * 1.7, path: [], act: at.act, model: null, mats: null, line: 0, rota: mine, leg: 0, until: 14 + i * 11 });
    }
    return { kind: 'station', plan: plan, people: people, floorY: 0, key: key, fab: true };
  }
  /* The way from one post to another: the hatches between, a point either
   * side of each so they are gone through and not cornered, and in the
   * trunk one side of the line going out and the other coming back. */
  function staffPath(plan, from, to) {
    var prev = {}, Q = [from.cell], i;
    prev[from.cell] = 0;
    for (i = 0; i < Q.length && Q[i] !== to.cell; i++) plan.ways.forEach(function (d) {
      var o = d.a === Q[i] ? d.b : d.b === Q[i] ? d.a : null;
      if (o && prev[o] === undefined) { prev[o] = { d: d, from: Q[i] }; Q.push(o); }
    });
    if (prev[to.cell] === undefined) return null;
    var legs = [], at = to.cell;
    while (prev[at]) { legs.unshift(prev[at]); at = prev[at].from; }
    var pts = [{ x: from.x, y: from.y + HALF + 0.5, z: from.z }], lane = to.z > from.z ? 0.8 : -0.8;
    legs.forEach(function (l) {
      var d = l.d, c = plan.byId[l.from], m = { x: (d.x0 + d.x1) / 2, y: (d.y0 + d.y1) / 2, z: (d.z0 + d.z1) / 2 }, s = (c[d.axis + '0'] + c[d.axis + '1']) / 2 < d.at ? -1 : 1;
      if (d.slide) m.y = Math.max(m.y, d.y0 + HALF + 0.1);
      [s, -s].forEach(function (e, k) {
        var p = { x: m.x, y: m.y, z: m.z };
        p[d.axis] = d.at + e * 0.9;
        /* Into the trunk, or out of it: by their own side. */
        if ((k ? (d.a === l.from ? d.b : d.a) : l.from) === 'trunk' && d.axis === 'y') p.x = lane * 0.5;
        if (k === 0 && d.slide) p.door = d.id;
        pts.push(p);
      });
      if (l.from === 'trunk' || (d.a === l.from ? d.b : d.a) === 'trunk') pts[pts.length - (l.from === 'trunk' ? 2 : 1)].lane = lane;
    });
    pts.push({ x: to.x, y: to.y + HALF + 0.5, z: to.z }, { x: to.x, y: to.y + HALF, z: to.z, last: true });
    /* The long legs of the trunk, out to the side of the line. */
    for (i = pts.length - 2; i >= 0; i--) if (pts[i].lane && pts[i + 1].lane && Math.abs(pts[i].z - pts[i + 1].z) > 4) {
      var g = pts[i + 1].z > pts[i].z ? 1 : -1;
      pts.splice(i + 1, 0, { x: lane, y: 2.7, z: pts[i].z + g * 2 }, { x: lane, y: 2.7, z: pts[i + 1].z - g * 2 });
    }
    return pts;
  }
  function angle(a, b, most) {
    var d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return a + Math.max(-most, Math.min(most, d));
  }
  function staffUpdate(sc, dt, ctx) {
    var plan = sc.plan, hold = {}, now = ctx.now || 0, you = global.Game && global.Game.walk && global.Game.walk.plan === plan ? global.Game.walk : null;
    dt = Math.min(0.1, dt);
    if (sc.t0 === undefined) sc.t0 = now;
    sc.people.forEach(function (p) {
      p.phase += dt * 1.3;
      if (ctx.talkTo && ctx.talkTo === p.id && you) { p.yaw = angle(p.yaw, Math.atan2(you.x - p.x, you.z - p.z), 3 * dt); p.tilt *= Math.exp(-3 * dt); p.until = Math.max(p.until, now - sc.t0 + 3); return; }
      if (!p.path.length) {
        var at = plan.posts[p.rota[p.leg % p.rota.length]];
        p.yaw = angle(p.yaw, at.yaw, 2 * dt); p.tilt *= Math.exp(-3 * dt); p.act = at.act;
        if (now - sc.t0 < p.until) return;
        var to = plan.posts[p.rota[(p.leg + 1) % p.rota.length]];
        p.path = staffPath(plan, at, to) || [];
        p.leg++; p.staff = to.job; p.act = 'drift';
        if (!p.path.length) { p.until = now - sc.t0 + 30; }
        return;
      }
      /* The middle of them is what goes along the path. */
      var s = Math.sin(p.tilt), up = [Math.sin(p.yaw) * s, Math.cos(p.tilt), Math.cos(p.yaw) * s];
      var c = [p.x + up[0] * HALF, p.y + up[1] * HALF, p.z + up[2] * HALF], q = p.path[0];
      var d = [q.x - c[0], q.y - c[1], q.z - c[2]], L = Math.hypot(d[0], d[1], d[2]), flat = Math.hypot(d[0], d[2]);
      if (q.door) {
        hold[q.door] = true;
        var dr = plan.ways.filter(function (w) { return w.id === q.door; })[0];
        if (dr && dr.shut && L < 0.5) return;
      } else if (p.path[1] && p.path[1].door) hold[p.path[1].door] = true;
      /* You in the way: they wait for you, though not for ever. */
      if (you && L > 1e-6) {
        var y = [you.x - c[0], you.y - c[1], you.z - c[2]], ly = Math.hypot(y[0], y[1], y[2]);
        if (ly < 1.3 && (y[0] * d[0] + y[1] * d[1] + y[2] * d[2]) / (ly * L) > 0.3 && (p.wait += dt) < 4) return;
        if (ly > 2) p.wait = 0;
      }
      /* And in file behind anybody going the same way. */
      if (L > 1e-6 && sc.people.some(function (o) {
        if (o === p || !o.path.length || Math.cos(o.yaw - p.yaw) < 0.6) return false;
        var e = [o.x - p.x, o.y - p.y, o.z - p.z], le = Math.hypot(e[0], e[1], e[2]);
        return le < 2.4 && (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / L > 0.3 * le + 0.05;
      }) && (p.file = (p.file || 0) + dt) < 6) return;
      p.file = 0;
      if (flat > 0.3) p.yaw = angle(p.yaw, Math.atan2(d[0], d[2]), 2.5 * dt);
      /* Head first along, upright to go up or down and to arrive. */
      var lean = q.last || flat < 0.3 ? 0 : 1.25 * flat / L;
      p.tilt += (lean - p.tilt) * Math.min(1, 2.5 * dt);
      var go = Math.min(L, STAFF_V * (q.last ? 0.5 : 1) * dt);
      if (L > 1e-6) c = [c[0] + d[0] / L * go, c[1] + d[1] / L * go, c[2] + d[2] / L * go];
      s = Math.sin(p.tilt);
      p.x = c[0] - Math.sin(p.yaw) * s * HALF; p.y = c[1] - Math.cos(p.tilt) * HALF; p.z = c[2] - Math.cos(p.yaw) * s * HALF;
      if (L < 0.12) { p.path.shift(); if (!p.path.length) { p.until = now - sc.t0 + 35 + (p.phase * 7.3) % 50; } }
    });
    return hold;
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
    partsFor: partsFor, podsAt: podsAt, staffScene: staffScene, staffUpdate: staffUpdate, staffPath: staffPath,
    layout: layout, start: start, step: step, look: look, facing: facing, settle: settle, updateDoors: updateDoors,
    free: free, cellAt: cellAt, nearest: nearest, meshFor: meshFor, panesFor: panesFor, liveMesh: liveMesh, quadsNear: quadsNear,
    anchor: anchor, STAND_OFF: STAND_OFF, RIDE_S: RIDE_S, RIDE_IN: RIDE_IN, rideAt: rideAt, runKm: runKm, realSeconds: realSeconds, ride: ride, weightAt: weightAt, feltAt: feltAt,
    EYE: EYE, BODY: BODY, REACH: REACH, PUSH_V: PUSH_V, HURRY_V: HURRY_V, PADDLE_V: PADDLE_V
  };
  global.FabFloor = FabFloor;
  if (typeof module !== 'undefined' && module.exports) module.exports = FabFloor;
})(typeof window !== 'undefined' ? window : globalThis);
