/* landguide.js - the landing guide: setting her down by hand (2026-12-25).
 *
 * Astra's design: a target area to put the ship down on, a marker that shows
 * when she is going to overshoot it, and whether the bottom of the hull is
 * parallel with the floor. The green outline on the deck (Sim.landingMark)
 * says WHERE; nothing said how the landing was going. Measured from the seat
 * of a Talon in front of a medium spine's doors: the speed on the glass was
 * 2.67 km/s and the altitude 161,987 km, both against the planet, and the
 * attitude ladder read "PITCH -90" for a ship lying perfectly level over the
 * deck, because a station's floor is square to its orbit and not to the
 * ground below. The outline itself is under her nose and out of the
 * windscreen for the whole of the last stretch.
 *
 * So this reads everything in the DECK's own frame, and shows four things
 * under one plain instruction and the keys that do it (advise):
 *   from above     the area, her own outline to the same scale and where she
 *                  will come down, with a line under it saying which is which;
 *   from the side  her pitch against the deck;
 *   from behind    her roll against the deck;
 *   and a tape     the height of the lowest part of her, and how fast it is
 *                  going down.
 *
 * WHAT IT CALLS GOOD IS WHAT THE GAME TAKES. The clamps wait until she has set
 * down: her lowest corner on the deck, her middle inside the outline and within
 * 20 degrees of level. How she stands to all that is read off the clamps
 * themselves (Sim.clampState), so there is one copy of the rule. A landing is
 * free up to Sim.LAND_SAFE_SPEED, and gear left up triples what a hard one
 * costs (Sim.landingDamage). GOOD is never shown for a landing that
 * would miss any of those: landguide.test.js puts her down wherever it is
 * shown and asks the game. So it takes a landing to be shown for: she is over
 * the deck, coming down, and touches inside the outline within TOUCH_S. A ship
 * that climbs, hovers over the outline or is under the deck is told the way to
 * go instead. It is stricter than the game in one thing: LEVEL_DEG is tighter
 * than the clamps' own. They take her facing anywhere and turn her themselves,
 * so her nose is not asked for: at some shipyards the autopilot brings her in
 * tail first, and a pilot who took over was told to turn her round for nothing.
 *
 * READ BY SOMEBODY WHO HAS NEVER SEEN IT (2026-12-27). It named its own parts
 * (the mark, the diamond) and left the pilot to work out what they were and
 * which key put a thing right. Now the top line says what to do and the line
 * under it which keys do it, in the ship's own frame however she is lying;
 * landkeys.test.js lands her with a pilot who presses what is shown and knows
 * nothing else.
 *
 * NOTHING IS TOLD BY COLOUR ALONE: every state has its own word and its own
 * shape, and a way to go is an arrow, never the name of a side.
 *
 * Stations only. A ground port takes a ship over from 2.5 km out (its
 * dockCaptureRadius; 1.2 km at an underground one), so there is no last
 * stretch there to fly by hand. */
(function (global) {
  'use strict';

  var SHOW_KM = 4;             // from the mark: as far as its words are readable (main.js MARK_WORDS_KM)
  var LOOK_S = 5;              // how far ahead the marker looks while she is not on her way down
  var TOUCH_S = 20;            // she is on her way down once her lowest corner is this close to the deck
  var STEP_S = 0.1;            // the longest step the clamps are asked on
  var LEVEL_DEG = 5;           // a Talon's lowest corner is then a metre under her middle
  var TRIM_KM = 0.025, ROUGH_DEG = 12;   // above this height, only a tilt past this is worth stopping for
  var CLOSE_KM = 0.3;          // gear, tilt and being under the deck are worth a warning from here in
  var UNDER_KM = 0.003;        // beside the outline with her feet this far under its deck: up first
  var STILL_KMS = 0.0003;      // slower than this she is not drifting anywhere
  var DEG = 180 / Math.PI;

  function walledIn(S) { return S.state === 'way' || S.state === 'out'; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /* Everything about the landing, in the deck's frame: `along` the way the
   * outline points, `side` to the right of that, `up` off the deck. Km,
   * km/s and degrees. Null where there is nothing to say. Pure. */
  function read(ship, port, mark, sys, t) {
    var Sim = global.Sim, V = global.V;
    if (!ship || !port || !mark || !Sim || !Sim.clampState) return null;
    var b = Sim.portBasis(port, sys, t), C = b ? Sim.clampState(ship, port, sys, t) : null;
    if (!C) return null;
    var r = port.radius || 1, c = Math.cos(mark.a), s = Math.sin(mark.a), D = mark.deck;
    function turn(e, n, u) { return { along: c * e + s * n, side: s * e - c * n, up: u }; }
    function dir(v, q) { return turn(V.dot(v, q.east), V.dot(v, q.north), V.dot(v, q.up)); }
    function at(p, q) {
      var d = V.sub(p, q.entrance.pos);
      return turn(V.dot(d, q.east) - D.x * r, V.dot(d, q.north) - D.y * r, V.dot(d, q.up) - D.z * r);
    }
    var p = { along: C.along, side: C.side, up: C.up };
    /* HOW SHE MOVES OVER THE DECK, which is not her velocity less the
     * station's. The deck goes round with the orbit (its axes are the way it
     * is going and the way up from its planet), and a kilometre or five from
     * the hub that is up to 4.3 m/s of deck sliding by under a ship that has
     * matched the hub exactly (306 stations; the middle one 0.3). So she is
     * placed in the frame half a second either side of now and the difference
     * taken, which has the turn in it, and the station's own fall cancels. */
    var H = 0.5, b1 = Sim.portBasis(port, sys, t + H), b0 = Sim.portBasis(port, sys, t - H);
    var q1 = at(V.addScaled(ship.pos, ship.vel, H), b1), q0 = at(V.addScaled(ship.pos, ship.vel, -H), b0);
    var v = { along: (q1.along - q0.along) / (2 * H), side: (q1.side - q0.side) / (2 * H), up: (q1.up - q0.up) / (2 * H) };

    var f = dir(ship.fwd, b), rt = dir(ship.right, b), u = dir(ship.up, b);
    var pitch = Math.asin(clamp(f.up, -1, 1)) * DEG, roll = Math.atan2(rt.up, u.up) * DEG;
    var tilt = Math.acos(clamp(u.up, -1, 1)) * DEG;
    /* Her nose over the deck; straight up or down it has no way to point
     * there, and her belly or her back does. */
    var hx = f.along, hy = f.side;
    if (Math.hypot(hx, hy) < 0.2) { var k = f.up > 0 ? -1 : 1; hx = u.along * k; hy = u.side * k; }

    /* Her middle over where it is when she stands there, and the lowest corner
     * of her, which is what will touch. */
    var hull = Sim.railHull(ship, port), height = C.up - C.rest, low = C.low;

    /* What a landing is charged for. */
    var speed = V.dist(ship.vel, b.entrance.vel), gear = !!ship.gear;
    var dmg = Sim.landingDamage(speed, gear), safe = Sim.LAND_SAFE_SPEED;

    /* WHERE SHE WILL BE. On her way down, the place she comes down at if
     * nothing is touched, which is the only marker a landing can be called good
     * by. Otherwise the place she will be LOOK_S from now: held inside the
     * outline it flies the approach, since it can only stay there if she slows
     * as she closes, and it says nothing about a landing. The first version
     * used the second one until she was LOOK_S from the deck, and called that
     * good: 79 of 144 such landings, flown on, came down outside the outline
     * (2026-12-25). */
    var hl = mark.l / 2 + mark.margin, hw = mark.w / 2 + mark.margin;
    var over0 = low - Sim.DECK_TOUCH_KM, down = -v.up, under = C.up <= 0 || (!C.inside && height < -UNDER_KM), tt = over0 > 0 && down > 5e-5 ? over0 / down : Infinity;
    /* Down already, if it is the deck she is over: outside the doors a ship
     * is often lower than the deck she is making for. */
    if (C.down && C.inside) tt = 0;
    var lands = tt <= TOUCH_S, T = lands ? tt : LOOK_S;
    var end = { along: p.along + v.along * T, side: p.side + v.side * T };
    function within(q) { return Math.abs(q.along) <= hl && Math.abs(q.side) <= hw; }
    /* And still in it STEP_S after she touches: the clamps are asked once a
     * step, and one that slides out over the edge between two is not taken. */
    var inArea = within(end) && (!lands || within({ along: end.along + v.along * STEP_S, side: end.side + v.side * STEP_S }));
    var flat = Math.hypot(p.along, p.side), dist = Math.hypot(flat, height);
    var drift = Math.hypot(v.along, v.side), away = end.along * v.along + end.side * v.side;
    /* Skimming in with her feet at the deck's height she is down the moment she
     * crosses into the outline, so she cannot go past it. */
    var skims = !C.inside && C.up > 0 && over0 <= 0 && crosses(p, v, hl, hw);
    var over = !inArea && drift > STILL_KMS && away > 0 && !skims && dist <= CLOSE_KM;
    /* Her speed over the deck, which is what she sees and what the rest of
     * this is in; a landing is charged for hers against the station's middle. */
    var pace = Math.hypot(drift, v.up), nose = Math.atan2(hy, hx);

    var S = {
      port: port.id, lift: !!mark.lift, dist: dist, flat: flat,
      pos: p, vel: v, end: end, lands: lands, drift: drift,
      heading: nose, pitch: pitch, roll: roll, tilt: tilt,
      height: height, low: low, down: down, under: under, touch: lands ? tt : null, pace: pace, speed: speed, gear: gear,
      damage: dmg, fatal: dmg > 0 && typeof ship.hullHp === 'number' && dmg >= ship.hullHp,
      hull: { l: hull.l, w: hull.w, h: hull.h }, area: { hl: hl, hw: hw },
      inArea: inArea, above: within(p), over: over, slow: Math.max(speed, pace) <= safe, level: tilt <= LEVEL_DEG,
      fine: Math.min((ship.maxAccel || 0) * 0.08, 0.005) || 0.002,
      axes: { fwd: f, right: rt, up: u }
    };
    S.state = stateOf(S);
    return S;
  }

  /* Whether going on from `p` at `v` she comes over the outline. */
  function crosses(p, v, hl, hw) {
    var from = 0, to = Infinity;
    [[p.along, v.along, hl], [p.side, v.side, hw]].forEach(function (q) {
      if (Math.abs(q[1]) < 1e-9) { if (Math.abs(q[0]) > q[2]) to = -1; return; }
      var a = (-q[2] - q[0]) / q[1], b = (q[2] - q[0]) / q[1];
      from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
    });
    return from <= to;
  }

  /* THE OUTLINE BEHIND A WALL. The reading cannot see walls, so main.js looks,
   * and says here where she is to go first: a place on the port's own way in
   * that she can see from where she is, in the deck's frame, or null where the
   * whole of it is behind the station. */
  function behind(S, way) { S.way = way || null; S.state = stateOf(S); return S; }
  /* The place she is making for, from her, and how that lies to her own axes. */
  function bound(S) {
    var q = S.way || { along: 0, side: 0, up: 0 }, a = q.along - S.pos.along, b = q.side - S.pos.side, c = q.up - S.pos.up;
    var d = Math.max(1e-9, Math.hypot(a, b, c));
    function on(x) { return (a * x.along + b * x.side + c * x.up) / d; }
    return { dist: d, up: c / d, ahead: on(S.axes.fwd), across: on(S.axes.right), over: on(S.axes.up) };
  }

  /* The one thing to do something about, worst first. */
  function stateOf(S) {
    var near = S.dist <= CLOSE_KM, walled = S.way !== undefined;
    if (!S.slow && S.dist <= S.speed * LOOK_S) return 'fast';
    if (S.way === null) return 'lost';
    if (near && S.under && !walled) return 'under';
    /* Level first: which way a key pushes her depends on how she lies, and she
     * comes down a ring's well on her nose. A few degrees can wait until she
     * is close to the deck. */
    if (near && !S.level && (S.low < TRIM_KM || S.tilt > ROUGH_DEG)) return 'tilt';
    /* Far out, her nose goes on the place where the way there is mostly down or
     * up, as it is in a ring's well: ahead is the one way she keeps going with
     * the key let go. And otherwise level. The flight assist takes off all her
     * way but what is along her nose, so one that is 20 degrees down sinks as
     * she comes, and from a kilometre and a half she went under the station
     * (2026-12-27). */
    if (!near && S.way !== null) {
      var q = bound(S), on = q.ahead > Math.cos(ROUGH_DEG / DEG);
      if (!on && Math.abs(q.up) > 0.7 && q.dist > CLOSE_KM) return 'aim';
      if (!on && S.tilt > ROUGH_DEG) return 'tilt';
    }
    if (S.over && !walled) return 'over';
    if (near && !S.gear) return 'gear';
    if (walled) return S.way.out ? 'out' : 'way';
    if (S.lands) return !S.inArea ? 'short' : S.slow && S.gear && S.level ? 'good' : S.above ? 'high' : 'fly';
    /* Over the outline, and not on her way down to it. */
    return S.inArea && S.above && !S.under ? 'high' : 'fly';
  }

  var INK = '#cfe0ff', DIM = '#7e93b3', GOOD = '#7dffb0', WARN = '#ffb86b', BAD = '#ff5a5a', AREA = '#38ff6a', CYAN = '#7dfaff';
  var SAYS = {
    fast: ['TOO FAST: SLOW DOWN', BAD, 'cross'], over: ['GOING PAST IT', BAD, 'back'], gear: ['PUT THE GEAR DOWN', WARN, 'cross'],
    tilt: ['LEVEL HER OUT', WARN, 'cross'], under: ['TOO LOW: GO UP', BAD, 'up'], high: ['GO DOWN TO LAND', CYAN, 'down'],
    short: ['COMING DOWN SHORT', WARN, 'to'], good: ['GOOD: KEEP COMING DOWN', GOOD, 'tick'], fly: ['FLY TO THE GREEN OUTLINE', CYAN, 'to'],
    aim: ['TURN HER NOSE TO THE WAY IN', WARN, 'cross'],
    way: ['FOLLOW THE ARROW IN', CYAN, 'to'], out: ['GET CLEAR OF THE STATION', WARN, 'to'], lost: ['THE STATION IS IN THE WAY', WARN, 'cross']
  };

  /* ---- WHICH KEY ----------------------------------------------------------
   * The push that puts right what the top line says, as the key that gives it
   * the way she is lying now: { keys: ['Shift', 'F'], does: 'down' }, or no
   * keys and what to do instead. `how` is what the reading cannot see:
   *   orbital  the thrust keys are in the orbit's frame, where none of this holds
   *   assist   letting go stops her (flight assist); else she drifts on
   *   was      what this said last frame, so it does not flicker between two
   * The speeds it asks for are ones the fine burn can stop her from. Pure. */
  var PUSH = [['fwd', 'W', 'S', 'forward', 'back'], ['right', 'D', 'A', 'across', 'across'], ['up', 'R', 'F', 'up', 'down']];
  var CRUISE_KMS = 0.015, SINK_KMS = 0.012, OVER_KM = 0.006;
  function advise(S, how) {
    how = how || {};
    var st = S.state, was = how.was || {};
    /* Nothing of the way in to be seen from here. The autopilot goes round. */
    if (st === 'lost') return { keys: ['T'], does: 'autopilot: it knows the way' };
    if (st === 'gear') return { keys: ['Shift', 'G'], does: 'gear down' };
    if (st === 'aim') {
      /* Behind her it is over the top, and either side will do. */
      var at = bound(S), nod = Math.abs(at.over) >= Math.abs(at.across) || (was.turn === 'nod' && at.ahead < 0);
      var ky = nod ? (at.over > 0 ? '\u2191' : '\u2193') : (at.across > 0 ? '\u2192' : '\u2190');
      if (nod && was.turn === 'nod' && at.ahead < -0.7) ky = was.arrow;
      return { keys: [ky], does: nod ? (ky === '\u2191' ? 'nose up' : 'nose down') : 'nose round', turn: nod ? 'nod' : 'round', arrow: ky };
    }
    if (st === 'tilt') {
      /* The bigger of the two first, and on with it until it is the smaller
       * by a way. Nose down in a ring's well her roll means nothing yet. */
      var pi = Math.abs(S.pitch), ro = Math.abs(S.roll), p = pi > 60 || (was.turn === 'pitch' ? pi + 3 > ro : was.turn === 'roll' ? pi > ro + 3 : pi >= ro);
      var tap = (p ? pi : ro) < ROUGH_DEG ? 'tap: ' : '';
      /* Upside down, on round the way she has started. */
      var qe = ro > 150 && was.turn === 'roll' ? was.arrow : S.roll > 0 ? 'E' : 'Q';
      return p ? { keys: [S.pitch > 0 ? '\u2193' : '\u2191'], does: tap + (S.pitch > 0 ? 'nose down' : 'nose up'), turn: 'pitch' }
               : { keys: [qe], does: tap + 'roll her level', turn: 'roll', arrow: qe };
    }
    if (how.orbital) return { keys: ['/'], does: 'SHIP frame first: these keys fly the orbit' };
    var v = S.vel, want = null, slowing = false, flat = Math.max(S.flat, 1e-9), only = null;
    var over = st === 'high' || st === 'good' || (Math.abs(S.pos.along) <= S.area.hl * 0.8 && Math.abs(S.pos.side) <= S.area.hw * 0.8);
    if (st === 'fast') { want = { along: 0, side: 0, up: 0 }; slowing = true; }
    else if (st === 'under') want = { along: 0, side: 0, up: 0.003 };
    else if (st === 'way' || st === 'out') {
      var wa = S.way.along - S.pos.along, ws = S.way.side - S.pos.side, wu = S.way.up - S.pos.up, wd = Math.max(1e-6, Math.hypot(wa, ws, wu));
      /* Through it and on, so never down to nothing. */
      var wg = Math.min(CRUISE_KMS, 0.004 + Math.sqrt(0.6 * S.fine * wd));
      want = { along: wa / wd * wg, side: ws / wd * wg, up: wu / wd * wg };
    }
    else {
      /* Down, once she is over the outline; until then to a place just above it. */
      var sink = Math.min(S.low > 0.15 ? CRUISE_KMS : SINK_KMS, 0.0015 + Math.sqrt(Math.max(0, S.low) * S.fine));
      if (over) want = { along: -S.pos.along * 0.1, side: -S.pos.side * 0.1, up: -sink };
      else {
        var h = S.low - OVER_KM, d = Math.hypot(flat, h), go = Math.min(CRUISE_KMS, 0.001 + Math.sqrt(0.6 * S.fine * d));
        want = { along: -S.pos.along / d * go, side: -S.pos.side / d * go, up: -h / d * go };
      }
      if (st === 'high' || st === 'good') only = 'up'; else if (st === 'over') only = 'flat';
    }
    var err = { along: want.along - v.along, side: want.side - v.side, up: want.up - v.up };
    if (only === 'up') err.along = err.side = 0; else if (only === 'flat') err.up = 0;
    var all = [], whole = Math.hypot(want.along, want.side, want.up);
    PUSH.forEach(function (q) {
      var a = S.axes[q[0]], e = a.along * err.along + a.side * err.side + a.up * err.up;
      var now = a.along * v.along + a.side * v.side + a.up * v.up, key = e > 0 ? q[1] : q[2], held = was.key === key || was.too === key;
      var asked = Math.abs(a.along * want.along + a.side * want.side + a.up * want.up);
      /* Worth a key when it is more than a tap and well off the speed it is
       * for; and then until it is about right. */
      if (Math.abs(e) < (held ? Math.max(0.0002, asked * 0.1) : Math.max(0.0005, S.fine * 0.25, asked * 0.3))) return;
      var brake = now * e < 0 && Math.abs(now) > 0.001;
      /* The flight assist stops her sideways and up and down by itself, the
       * moment the key is let go; and a little to one side can wait. */
      if (brake && how.assist && q[0] !== 'fwd') return;
      if (!held && Math.abs(e) < whole * 0.2) return;
      all.push({ size: Math.abs(e) * (held ? 1.5 : 1), key: key, does: e > 0 ? q[3] : q[4], brake: brake });
    });
    all.sort(function (x, y) { return y.size - x.size; });
    var best = all[0], too = all[1];
    var ax = S.axes.fwd, coasts = S.pace > 0.001 && (!how.assist || Math.abs(ax.along * v.along + ax.side * v.side + ax.up * v.up) > 0.7 * S.pace);
    if (!best) return { keys: [], does: st === 'good' ? 'let go for a moment' : coasts ? 'hands off: she keeps going' : 'let go of the keys' };
    /* Two at once where she has to go both ways: a yard's outline can be well
     * off to one side of the doors. Never one to push and one to brake. */
    if (slowing || best.brake || !too || too.brake || too.size < best.size * 0.4) too = null;
    return { keys: ['Shift', best.key].concat(too ? [too.key] : []), key: best.key, too: too ? too.key : null,
             does: slowing || best.brake ? 'slow down' : too ? best.does + ' and ' + too.does : best.does };
  }

  function metres(km) {
    var m = km * 1000, a = Math.abs(m);
    return a >= 1000 ? (m / 1000).toFixed(2) + ' km' : a < 9.95 ? (m.toFixed(1) === '-0.0' ? '0.0' : m.toFixed(1)) + ' m' : Math.round(m) + ' m';
  }
  function rate(kms) { return Math.abs(kms * 1000).toFixed(1) + ' m/s'; }

  /* A point over the deck as she sees it from above with her nose up the
   * screen: [right, ahead] of her middle, km. */
  function seen(S, q) {
    var c = Math.cos(S.heading), s = Math.sin(S.heading), a = q.along - S.pos.along, d = q.side - S.pos.side;
    return [-s * a + c * d, c * a + s * d];
  }

  var W = 300, H = 380;
  var K_MIN = 0.72;            // its smallest type is then as small as the HUD's own
  function at(k) { return { w: Math.round(W * k), h: Math.round(H * k), k: k }; }
  function size(w, h) { return at(clamp(Math.min(h / 900, w / 1600), K_MIN, 1.2)); }

  function hullShape(ctx, l, w) {            // from above, nose up the screen
    ctx.beginPath();
    ctx.moveTo(-0.08 * w, -0.5 * l); ctx.lineTo(0.08 * w, -0.5 * l); ctx.lineTo(0.5 * w, -0.1 * l);
    ctx.lineTo(0.5 * w, 0.5 * l); ctx.lineTo(-0.5 * w, 0.5 * l); ctx.lineTo(-0.5 * w, -0.1 * l);
    ctx.closePath();
  }
  function text(ctx, s, x, y, color, px, align) {
    ctx.font = 'bold ' + px + 'px ui-monospace, monospace';
    ctx.textAlign = align || 'left'; ctx.fillStyle = color; ctx.fillText(s, x, y); ctx.textAlign = 'left';
  }
  function arrow(ctx, x, y, dx, dy, len, color, wide, head) {
    if (global.Render && global.Render.drawArrow) global.Render.drawArrow(ctx, x, y, dx, dy, len, color, wide || 2, head || 7);
  }
  function tick(ctx, x, y, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x - 2, y + 5); ctx.lineTo(x + 7, y - 6); ctx.stroke();
  }
  function cross(ctx, x, y, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath();
    ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke();
  }

  /* The keys as keys, and what they do: `x`, `y` the corner of the first. */
  function keysLine(ctx, a, x, y) {
    a.keys.forEach(function (s, i) {
      if (i) { text(ctx, '+', x + 3, y + 13, DIM, 11); x += 13; }
      var w = s.length * 7.3 + 12;
      ctx.fillStyle = 'rgba(207,224,255,0.14)'; ctx.fillRect(x, y, w, 18);
      ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 17);
      text(ctx, s, x + w / 2, y + 13, '#ffffff', 12, 'center');
      x += w;
    });
    text(ctx, a.does, a.keys.length ? x + 8 : x, y + 13, INK, 12);
  }
  /* What is what on the view from above. */
  function legend(ctx, S, x, y) {
    ctx.save(); ctx.translate(x + 4, y - 4); hullShape(ctx, 12, 7);
    ctx.fillStyle = 'rgba(207,224,255,0.28)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
    text(ctx, 'you', x + 12, y, INK, 10);
    diamond(ctx, x + 46, y - 4, 4, markColor(S), S.lands);
    text(ctx, S.lands ? 'touching down' : 'you in ' + LOOK_S + ' s', x + 55, y, INK, 10);
    ctx.strokeStyle = AREA; ctx.lineWidth = 2; ctx.strokeRect(x + 146, y - 9, 9, 9);
    text(ctx, 'land here', x + 161, y, INK, 10);
  }

  /* The panel, its frame already painted (main.js `panel`): x, y its corner.
   * `advice` is advise()'s, asked by main.js, which knows the rest. */
  function draw(ctx, S, x, y, k, advice) {
    var say = SAYS[S.state], tone = say[1];
    ctx.save();
    ctx.translate(x, y); ctx.scale(k, k);
    ctx.lineJoin = 'round';
    text(ctx, 'LANDING GUIDE', 12, 18, DIM, 11);
    text(ctx, metres(S.dist) + ' to go', W - 12, 18, INK, 11, 'right');

    /* The state: its shape, then its word. A way to go is worked out from
     * where the marker is, so it is the way to push her. */
    var goal = walledIn(S) ? S.way : S.state === 'fly' && !S.lands ? { along: 0, side: 0, up: S.pos.up - S.height } : null;
    var climb = goal ? goal.up - S.pos.up : 0, kind = say[2];
    var to = walledIn(S) ? seen(S, S.way) : seen(S, { along: S.pos.along - (S.state === 'fly' && !S.lands ? S.pos.along : S.end.along),
                       side: S.pos.side - (S.state === 'fly' && !S.lands ? S.pos.side : S.end.side) });
    /* A way in that is mostly up or down has no arrow on a view from above. */
    if (goal && Math.abs(climb) > 2 * Math.hypot(to[0], to[1])) kind = climb < 0 ? 'down' : 'up';
    if (kind === 'tick') tick(ctx, 24, 38, tone);
    else if (kind === 'cross') cross(ctx, 24, 38, tone);
    else if (kind === 'down' || kind === 'up') {      // on to the deck, or up through it: the bar is the deck
      var dn = kind === 'down';
      ctx.strokeStyle = tone; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(15, dn ? 47 : 38); ctx.lineTo(33, dn ? 47 : 38); ctx.stroke();
      arrow(ctx, 24, dn ? 28 : 48, 0, dn ? 1 : -1, dn ? 17 : 20, tone, 2.5, 8);
    }
    else {
      var tl = Math.hypot(to[0], to[1]);
      if (tl > 1e-6) arrow(ctx, 24 - to[0] / tl * 10, 38 + to[1] / tl * 10, to[0] / tl, -to[1] / tl, 20, tone, 2.5, 9);
    }
    text(ctx, say[0], 42, 43, tone, 14);
    keysLine(ctx, advice || advise(S), 12, 54);

    plan(ctx, S, 10, 78, 188, tone, to);
    tape(ctx, S, 212, 78, 78, 188);
    legend(ctx, S, 12, 280);
    level(ctx, 10, 288, 'FROM THE SIDE', S.hull.l, S.hull.h, -S.pitch, S.pitch, true);
    level(ctx, 154, 288, 'FROM BEHIND', S.hull.w, S.hull.h, -S.roll, S.roll, false);

    var hit = S.damage > 0 ? (S.fatal ? ' LOSES HER' : ' -' + Math.max(1, Math.round(S.damage)) + ' hull') : '';
    text(ctx, 'speed', 12, H - 10, DIM, 11);
    text(ctx, rate(S.pace) + hit, 52, H - 10, S.slow ? GOOD : S.fatal ? BAD : WARN, 11);
    if (!hit) text(ctx, 'max ' + Math.round((global.Sim ? global.Sim.LAND_SAFE_SPEED : 0.02) * 1000), 118, H - 10, DIM, 11);
    text(ctx, S.gear ? 'gear down' : 'gear UP', W - 12, H - 10, S.gear ? GOOD : WARN, 11, 'right');
    ctx.restore();
  }

  /* FROM ABOVE, with her nose up the screen, so up is always the way ahead
   * pushes her. It holds her, the area and the marker, and zooms in as they
   * come together. */
  function plan(ctx, S, x, y, n, tone, to) {
    var cx = x + n / 2, cy = y + n / 2;
    var c = seen(S, { along: 0, side: 0 }), e = seen(S, S.end), cd = Math.hypot(c[0], c[1]);
    /* The mark is let go off the edge past a kilometre: an arrow says where. */
    var m = Math.min(1, 1 / Math.max(cd, 1e-6)), pad = Math.max(S.hull.l * 0.55, S.area.hl) + 0.004;
    var x0 = Math.min(0, c[0] * m, e[0]), x1 = Math.max(0, c[0] * m, e[0]), y0 = Math.min(0, c[1] * m, e[1]), y1 = Math.max(0, c[1] * m, e[1]);
    var half = Math.max((x1 - x0) / 2, (y1 - y0) / 2) + pad, px = n / 2 / half, turn = -S.heading;
    cx -= (x0 + x1) / 2 * px; cy += (y0 + y1) / 2 * px;
    ctx.save();
    ctx.fillStyle = 'rgba(4,10,14,0.85)'; ctx.fillRect(x, y, n, n);
    ctx.strokeStyle = 'rgba(120,160,220,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, n - 1, n - 1);
    ctx.beginPath(); ctx.rect(x, y, n, n); ctx.clip();
    /* The area: the outline on the deck and its corners. */
    ctx.save();
    ctx.translate(cx + c[0] * px, cy - c[1] * px); ctx.rotate(turn);
    var L = S.area.hl * px, B = S.area.hw * px, q = Math.min(L, B) * 0.45;
    ctx.fillStyle = 'rgba(56,255,106,0.10)'; ctx.fillRect(-B, -L, 2 * B, 2 * L);
    ctx.strokeStyle = AREA; ctx.lineWidth = 1; ctx.strokeRect(-B, -L, 2 * B, 2 * L);
    ctx.lineWidth = 3; ctx.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (m) {
      ctx.moveTo(m[0] * B, m[1] * (L - q)); ctx.lineTo(m[0] * B, m[1] * L); ctx.lineTo(m[0] * (B - q), m[1] * L);
    });
    ctx.stroke();
    ctx.restore();

    /* Her, to the same scale. */
    var len = Math.max(9, S.hull.l * px), wid = Math.max(5, S.hull.w * px);
    ctx.save(); ctx.translate(cx, cy); hullShape(ctx, len, wid);
    ctx.fillStyle = 'rgba(207,224,255,0.28)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();

    /* And where she is going to be: her outline again, dashed while it is
     * only a look ahead and solid once she is coming down there. */
    var ex = cx + e[0] * px, ey = cy - e[1] * px, far = Math.hypot(ex - cx, ey - cy), mk = markColor(S);
    ctx.strokeStyle = mk; ctx.lineWidth = 1.5;
    if (far > 6) {
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.save(); ctx.translate(ex, ey); hullShape(ctx, len, wid); if (!S.lands) ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
    }
    diamond(ctx, ex, ey, 5, mk, S.lands);
    if (S.over) {                            // back to the area from where she will be
      var bx = c[0] - e[0], by = c[1] - e[1], bl = Math.hypot(bx, by);
      if (bl * px > 16) arrow(ctx, ex + bx / bl * 9, ey - by / bl * 9, bx / bl, -by / bl, Math.min(34, bl * px - 9), BAD, 2.5, 9);
    }
    /* Off the plan altogether: which way it is. */
    if (m < 1 || walledIn(S)) {
      var g = walledIn(S) ? to : c, gd = Math.max(1e-6, Math.hypot(g[0], g[1])), ux = g[0] / gd, uy = -g[1] / gd;
      arrow(ctx, clamp(cx + ux * n, x + 34, x + n - 34) - ux * 12, clamp(cy + uy * n, y + 34, y + n - 34) - uy * 12, ux, uy, 28, walledIn(S) ? CYAN : AREA, 3, 11);
    }
    ctx.restore();
    /* A length to read it by. */
    var bar = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].filter(function (m) { return m * px <= n * 0.4; }).pop() || 0.01;
    ctx.fillStyle = 'rgba(4,10,14,0.85)'; ctx.fillRect(x + 2, y + n - 16, bar * px + 44, 14);
    ctx.strokeStyle = DIM; ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(x + 6, y + n - 10); ctx.lineTo(x + 6, y + n - 6); ctx.lineTo(x + 6 + bar * px, y + n - 6); ctx.lineTo(x + 6 + bar * px, y + n - 10); ctx.stroke();
    text(ctx, Math.round(bar * 1000) + ' m', x + 11 + bar * px, y + n - 5, DIM, 10);
  }
  /* Green is only ever a place she comes down at. */
  function markColor(S) { return S.over || S.under ? BAD : !S.inArea ? WARN : S.lands ? GOOD : CYAN; }
  function diamond(ctx, x, y, d, color, solid) {
    ctx.beginPath(); ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
    if (solid) ctx.fill(); else ctx.stroke();
  }

  /* HEIGHT, on a scale that opens out near the deck: half the tape is the
   * last fifty metres. */
  var TAPE_KM = 0.2;
  function tape(ctx, S, x, y, w, n) {
    text(ctx, 'HEIGHT', x + w / 2, y + 10, DIM, 10, 'center');
    text(ctx, metres(S.low), x + w / 2, y + 26, S.low < 0 ? WARN : INK, 13, 'center');
    var top = y + 38, bot = y + n - 26, tx = x + 30;
    function at(km) { return bot - (bot - top) * Math.sqrt(clamp(km, 0, TAPE_KM) / TAPE_KM); }
    ctx.strokeStyle = DIM; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx, top); ctx.lineTo(tx, bot);
    [0.01, 0.05, 0.1, 0.2].forEach(function (km) { ctx.moveTo(tx - 4, at(km)); ctx.lineTo(tx, at(km)); });
    ctx.stroke();
    [0.01, 0.05, 0.1, 0.2].forEach(function (km) { text(ctx, String(Math.round(km * 1000)), tx - 7, at(km) + 3, DIM, 9, 'right'); });
    ctx.strokeStyle = AREA; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(tx - 12, bot + 1); ctx.lineTo(tx + 26, bot + 1); ctx.stroke();
    var hy = at(S.low), moving = Math.abs(S.down) > 5e-5, bad = S.down > (global.Sim ? global.Sim.LAND_SAFE_SPEED : 0.02);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(tx + 2, hy); ctx.lineTo(tx + 12, hy - 5); ctx.lineTo(tx + 12, hy + 5); ctx.closePath(); ctx.fill();
    if (moving) {
      var d = S.down > 0 ? 1 : -1, ln = clamp(10 + Math.abs(S.down) * 1500, 12, 40);
      if (d > 0) ln = Math.max(10, Math.min(ln, bot - hy + 4));
      arrow(ctx, tx + 20, hy, 0, d, ln, bad ? BAD : CYAN, 2, 7);
    }
    text(ctx, (moving ? (S.down > 0 ? '▼ ' : '▲ ') : '') + rate(S.down), x + w / 2, y + n - 6, bad ? BAD : INK, 11, 'center');
  }

  /* ONE OF THE TWO LEVELS: the deck as a line, her as a block of her own
   * length and height standing at her own angle, the angle in figures, and
   * where it is too much an arrow at the low end, the way it has to go.
   * `turn` is the angle on the screen, clockwise. */
  var LW = 136, LH = 66;
  function level(ctx, x, y, name, len, tall, turn, deg, nosed) {
    var ok = Math.abs(deg) <= LEVEL_DEG, col = ok ? GOOD : WARN, cx = x + LW / 2, cy = y + 34;
    ctx.save();
    ctx.fillStyle = 'rgba(4,10,14,0.85)'; ctx.fillRect(x, y, LW, LH);
    ctx.strokeStyle = 'rgba(120,160,220,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, LW - 1, LH - 1);
    ctx.beginPath(); ctx.rect(x, y, LW, LH); ctx.clip();
    ctx.strokeStyle = AREA; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 8, y + 57); ctx.lineTo(x + LW - 8, y + 57); ctx.stroke();
    var L = 72, T = clamp(L * tall / Math.max(len, 1e-6), 9, 24), a = turn / DEG;
    ctx.translate(cx, cy); ctx.rotate(a);
    ctx.beginPath();
    if (nosed) { ctx.moveTo(-L / 2, -T / 2); ctx.lineTo(L * 0.2, -T / 2); ctx.lineTo(L / 2, T * 0.1); ctx.lineTo(L / 2, T / 2); ctx.lineTo(-L / 2, T / 2); }
    else { ctx.moveTo(-L * 0.22, -T / 2); ctx.lineTo(L * 0.22, -T / 2); ctx.lineTo(L / 2, T * 0.15); ctx.lineTo(L / 2, T / 2); ctx.lineTo(-L / 2, T / 2); ctx.lineTo(-L / 2, T * 0.15); }
    ctx.closePath(); ctx.fillStyle = 'rgba(207,224,255,0.20)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    /* Her bottom is the line to lay along the deck. */
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-L / 2 - 6, T / 2 + 2); ctx.lineTo(L / 2 + 6, T / 2 + 2); ctx.stroke();
    ctx.restore();
    if (!ok) {
      var e = Math.sin(a) > 0 ? 1 : -1;      // the end that is lower on the screen
      if (Math.abs(turn) > 90) e = 0;
      if (e) arrow(ctx, x + LW / 2 + e * 56, y + 46, 0, -1, 26, WARN, 2.5, 9);
    }
    text(ctx, name, x + 5, y + 11, DIM, 9);
    text(ctx, ok ? 'LEVEL' : Math.round(Math.abs(deg)) + '° off', x + LW - 5, y + 11, col, 11, 'right');
  }

  /* THE MARKER IN THE WORLD, on the deck itself where she is going to be, and
   * a line from it to the middle of the area. `project` is the camera's. */
  function worldAt(S, port, mark, sys, t, q) {
    var V = global.V, b = global.Sim.portBasis(port, sys, t), r = port.radius || 1, c = Math.cos(mark.a), s = Math.sin(mark.a);
    return V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, mark.deck.x * r + c * q.along + s * q.side),
                                   b.north, mark.deck.y * r + s * q.along - c * q.side), b.up, mark.deck.z * r);
  }
  var MARKER_KM = 0.6;
  function drawMarker(ctx, cam, S, port, mark, sys, t) {
    if (S.dist > MARKER_KM || !cam || !cam.project) return false;
    var e = cam.project(worldAt(S, port, mark, sys, t, S.end)), m = cam.project(worldAt(S, port, mark, sys, t, { along: 0, side: 0 }));
    if (!e || e.behindEye) return false;
    var col = markColor(S);
    ctx.save();
    if (m && !m.behindEye && Math.hypot(m.x - e.x, m.y - e.y) > 14) {
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(m.x, m.y); ctx.stroke(); ctx.setLineDash([]);
    }
    diamond(ctx, e.x, e.y, 8, col, S.lands);
    if (S.over) text(ctx, 'GOING PAST IT', e.x, e.y + 24, col, 12, 'center');
    ctx.restore();
    return true;
  }

  var api = { read: read, behind: behind, advise: advise, SAYS: SAYS, draw: draw, drawMarker: drawMarker, size: size, at: at, K_MIN: K_MIN, worldAt: worldAt,
              SHOW_KM: SHOW_KM, LOOK_S: LOOK_S, TOUCH_S: TOUCH_S, LEVEL_DEG: LEVEL_DEG, CLOSE_KM: CLOSE_KM, MARKER_KM: MARKER_KM };
  global.LandGuide = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
