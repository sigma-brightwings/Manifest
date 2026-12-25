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
 * So this reads everything in the DECK's own frame, and shows four things:
 *   from above     the area, her own outline to the same scale, where she will
 *                  come down, and how far her nose is off the outline's;
 *   from the side  her pitch against the deck;
 *   from behind    her roll against the deck;
 *   and a tape     the height of the lowest part of her, and how fast it is
 *                  going down.
 *
 * WHAT IT CALLS GOOD IS WHAT THE GAME TAKES. The clamps close on a ship whose
 * middle is within Sim.BERTH_CAPTURE_KM of Sim.catchPoint (berthCapture), a
 * landing is free up to Sim.LAND_SAFE_SPEED, and gear left up triples what a
 * hard one costs (Sim.landingDamage). ON THE MARK is never shown for a landing
 * that would miss any of those: landguide.test.js puts her down wherever it is
 * shown and asks the game. So it takes a landing to be shown for: she is over
 * the deck, coming down, and touches inside the outline within TOUCH_S. A ship
 * that climbs, hovers over the outline or is under the deck is told the way to
 * go instead. It is stricter than the game in two things. The clamps take her
 * at any tilt and facing anywhere, and stand her level and turned themselves,
 * so LEVEL_DEG and NOSE_DEG are advice, never called damage.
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
  var LEVEL_DEG = 5;           // a Talon's lowest corner is then a metre under her middle
  var NOSE_DEG = 15;           // her nose off the way the outline points
  var CLOSE_KM = 0.3;          // gear, tilt, nose and being under the deck are worth a warning from here in
  var ON_KM = 0.0003;          // and this close over it, she is on it
  var UNDER_KM = 0.003;        // her feet this far under the deck: she is below it, not standing on it
  var MARGIN_KM = 0.005;       // the outline's own margin round her (render.js MARK_MARGIN_KM)
  var STILL_KMS = 0.0003;      // slower than this she is not drifting anywhere
  var DEG = 180 / Math.PI;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /* Everything about the landing, in the deck's frame: `along` the way the
   * outline points, `side` to the right of that, `up` off the deck. Km,
   * km/s and degrees. Null where there is nothing to say. Pure. */
  function read(ship, port, mark, sys, t) {
    var Sim = global.Sim, Gen = global.Gen, V = global.V;
    if (!ship || !port || !mark || !Sim || !Gen) return null;
    var b = Sim.portBasis(port, sys, t), g = Gen.bayGeometry(port);
    if (!b || !g) return null;
    var r = port.radius || 1, c = Math.cos(mark.a), s = Math.sin(mark.a), D = mark.deck;
    function turn(e, n, u) { return { along: c * e + s * n, side: s * e - c * n, up: u }; }
    function dir(v, q) { return turn(V.dot(v, q.east), V.dot(v, q.north), V.dot(v, q.up)); }
    function at(p, q) {
      var d = V.sub(p, q.entrance.pos);
      return turn(V.dot(d, q.east) - D.x * r, V.dot(d, q.north) - D.y * r, V.dot(d, q.up) - D.z * r);
    }
    var p = at(ship.pos, b);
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

    var hull = Sim.railHull(ship, port), rest = (g.standoff || 0) * r + (hull.rise || 0);
    var height = p.up - rest;
    /* The lowest corner of her, which is what will touch. */
    var low = height - (Math.abs(f.up) * hull.l / 2 + Math.abs(rt.up) * hull.w / 2);

    /* What the clamps will measure and charge for. */
    var speed = V.dist(ship.vel, b.entrance.vel), gear = !!ship.gear;
    var dmg = Sim.landingDamage(speed, gear), safe = Sim.LAND_SAFE_SPEED;
    var catchKm = Sim.BERTH_CAPTURE_KM;
    /* The place they measure her middle to, asked of the clamps themselves
     * (Sim.catchPoint), and how far off the middle of the mark hers may be
     * when she touches: all of the forty metres for a ship put down level,
     * less for one that comes down on a corner, whose middle is then higher.
     * A metre is kept back for the step the clamps are asked on. */
    var bs = Sim.berthState(port, sys, t, mark.at);
    if (!bs) return null;
    var home = at(Sim.catchPoint(ship, port, bs, mark.at), b), over0 = p.up - low - home.up;
    var reach = Math.max(0, Math.sqrt(Math.max(0, catchKm * catchKm - over0 * over0)) - 0.001);

    /* WHERE SHE WILL BE. On her way down, the place she comes down at if
     * nothing is touched, which is the only marker a landing can be called good
     * by. Otherwise the place she will be LOOK_S from now: held inside the
     * outline it flies the approach, since it can only stay there if she slows
     * as she closes, and it says nothing about a landing. The first version
     * used the second one until she was LOOK_S from the deck, and called that
     * good: 79 of 144 such landings, flown on, came down outside the outline
     * (2026-12-25). */
    var hl = mark.l / 2 + MARGIN_KM, hw = mark.w / 2 + MARGIN_KM;
    var down = -v.up, under = height < -UNDER_KM, tt = low > 0 && down > 5e-5 ? low / down : Infinity;
    /* Down already, if it is the deck she is over: outside the doors a ship
     * is often lower than the deck she is making for. */
    if (low <= ON_KM && !under && v.up <= 5e-5 && Math.abs(p.along) <= hl && Math.abs(p.side) <= hw) tt = 0;
    var lands = tt <= TOUCH_S, T = lands ? tt : LOOK_S;
    var end = { along: p.along + v.along * T, side: p.side + v.side * T };
    var inArea = Math.abs(end.along) <= hl && Math.abs(end.side) <= hw && Math.hypot(end.along - home.along, end.side - home.side) <= reach;
    var drift = Math.hypot(v.along, v.side), away = end.along * v.along + end.side * v.side;
    var over = !inArea && drift > STILL_KMS && away > 0;
    /* Her speed over the deck, which is what she sees and what the rest of
     * this is in; the clamps charge for hers against the station's middle. */
    var pace = Math.hypot(drift, v.up), nose = Math.atan2(hy, hx);
    var flat = Math.hypot(p.along, p.side), dist = Math.hypot(p.along - home.along, p.side - home.side, p.up - home.up);

    var S = {
      port: port.id, lift: !!mark.lift, dist: dist, flat: flat,
      pos: p, vel: v, end: end, lands: lands, drift: drift,
      heading: nose, pitch: pitch, roll: roll, tilt: tilt,
      height: height, low: low, down: down, under: under, touch: lands ? tt : null, pace: pace, speed: speed, gear: gear,
      damage: dmg, fatal: dmg > 0 && typeof ship.hullHp === 'number' && dmg >= ship.hullHp,
      hull: { l: hull.l, w: hull.w, h: hull.h }, area: { hl: hl, hw: hw }, home: home, reach: reach,
      inArea: inArea, over: over, slow: Math.max(speed, pace) <= safe, level: tilt <= LEVEL_DEG,
      square: Math.abs(nose) * DEG <= NOSE_DEG
    };
    S.state = stateOf(S, catchKm);
    return S;
  }

  /* The one thing to do something about, worst first. */
  function stateOf(S, catchKm) {
    var near = S.dist <= CLOSE_KM;
    if (!S.slow && S.dist - catchKm <= S.speed * LOOK_S) return 'fast';
    if (near && S.under) return 'under';
    if (S.over) return 'over';
    if (near && !S.gear) return 'gear';
    if (near && !S.level) return 'tilt';
    if (near && !S.square) return 'nose';
    if (S.lands) return !S.inArea ? 'short' : S.slow && S.gear && S.level && S.square ? 'good' : 'fly';
    /* Over the outline, or about to be, and not on her way down to it. */
    return S.inArea && !S.under ? 'high' : 'fly';
  }

  var INK = '#cfe0ff', DIM = '#7e93b3', GOOD = '#7dffb0', WARN = '#ffb86b', BAD = '#ff5a5a', AREA = '#38ff6a', CYAN = '#7dfaff';
  var SAYS = {
    fast: ['TOO FAST', BAD, 'cross'], over: ['OVERSHOOT', BAD, 'back'], gear: ['GEAR UP: Shift+G', WARN, 'cross'],
    tilt: ['NOT LEVEL', WARN, 'cross'], nose: ['TURN HER NOSE', WARN, 'turn'], under: ['UNDER THE DECK', BAD, 'up'], high: ['GO DOWN TO LAND', CYAN, 'down'],
    short: ['SHORT', WARN, 'to'], good: ['ON THE MARK', GOOD, 'tick'], fly: ['FLY TO THE MARK', CYAN, 'to']
  };

  function metres(km) {
    var m = km * 1000, a = Math.abs(m);
    return a >= 1000 ? (m / 1000).toFixed(2) + ' km' : a < 9.95 ? m.toFixed(1) + ' m' : Math.round(m) + ' m';
  }
  function rate(kms) { return Math.abs(kms * 1000).toFixed(1) + ' m/s'; }

  /* A point over the deck as she sees it from above with her nose up the
   * screen: [right, ahead] of her middle, km. */
  function seen(S, q) {
    var c = Math.cos(S.heading), s = Math.sin(S.heading), a = q.along - S.pos.along, d = q.side - S.pos.side;
    return [-s * a + c * d, c * a + s * d];
  }

  var W = 300, H = 352;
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

  /* The panel, its frame already painted (main.js `panel`): x, y its corner. */
  function draw(ctx, S, x, y, k) {
    var say = SAYS[S.state], tone = say[1];
    ctx.save();
    ctx.translate(x, y); ctx.scale(k, k);
    ctx.lineJoin = 'round';
    text(ctx, 'LANDING GUIDE', 12, 18, DIM, 11);
    text(ctx, 'mark ' + metres(S.dist), W - 12, 18, INK, 11, 'right');

    /* The state: its shape, then its word. A way to go is worked out from
     * where the marker is, so it is the way to push her. */
    var to = seen(S, { along: S.pos.along - (S.state === 'fly' && !S.lands ? S.pos.along : S.end.along),
                       side: S.pos.side - (S.state === 'fly' && !S.lands ? S.pos.side : S.end.side) });
    if (say[2] === 'tick') tick(ctx, 24, 38, tone);
    else if (say[2] === 'cross') cross(ctx, 24, 38, tone);
    else if (say[2] === 'turn') turnArrow(ctx, 24, 39, 8, S.heading, tone);
    else if (say[2] === 'down' || say[2] === 'up') {      // on to the deck, or up through it: the bar is the deck
      var dn = say[2] === 'down';
      ctx.strokeStyle = tone; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(15, dn ? 47 : 38); ctx.lineTo(33, dn ? 47 : 38); ctx.stroke();
      arrow(ctx, 24, dn ? 28 : 48, 0, dn ? 1 : -1, dn ? 17 : 20, tone, 2.5, 8);
    }
    else {
      var tl = Math.hypot(to[0], to[1]);
      if (tl > 1e-6) arrow(ctx, 24 - to[0] / tl * 10, 38 + to[1] / tl * 10, to[0] / tl, -to[1] / tl, 20, tone, 2.5, 9);
    }
    text(ctx, say[0], 42, 43, tone, 14);

    plan(ctx, S, 10, 56, 196, tone, to);
    tape(ctx, S, 216, 56, 74, 196);
    level(ctx, 10, 260, 'FROM THE SIDE', S.hull.l, S.hull.h, -S.pitch, S.pitch, true);
    level(ctx, 154, 260, 'FROM BEHIND', S.hull.w, S.hull.h, -S.roll, S.roll, false);

    var hit = S.damage > 0 ? (S.fatal ? ' LOSES HER' : ' -' + Math.max(1, Math.round(S.damage)) + ' hull') : '';
    text(ctx, 'speed', 12, H - 10, DIM, 11);
    text(ctx, rate(S.pace) + hit, 52, H - 10, S.slow ? GOOD : S.fatal ? BAD : WARN, 11);
    text(ctx, S.gear ? 'gear DOWN' : 'gear UP', W - 12, H - 10, S.gear ? GOOD : WARN, 11, 'right');
    ctx.restore();
  }

  /* The way to turn her, from above: `off` is how far her nose is clockwise
   * of the outline's, so the arrow goes the other way round. */
  function turnArrow(ctx, x, y, rad, off, color) {
    var ccw = off > 0, a0 = ccw ? -0.15 * Math.PI : -0.85 * Math.PI, a1 = ccw ? -1.25 * Math.PI : 0.25 * Math.PI;
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, rad, a0, a1, ccw); ctx.stroke();
    var d = ccw ? 1 : -1, ex = x + Math.cos(a1) * rad, ey = y + Math.sin(a1) * rad, tx = d * Math.sin(a1), ty = -d * Math.cos(a1);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(ex + tx * 6, ey + ty * 6);
    ctx.lineTo(ex - ty * 4.5, ey + tx * 4.5); ctx.lineTo(ex + ty * 4.5, ey - tx * 4.5); ctx.closePath(); ctx.fill();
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
    /* The area: the outline on the deck, its corners and the way her nose
     * goes on it; and round it the reach of the clamps, dashed. */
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
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-q * 0.7, -L * 0.45 + q * 0.7); ctx.lineTo(0, -L * 0.45); ctx.lineTo(q * 0.7, -L * 0.45 + q * 0.7); ctx.stroke();
    ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(125,250,255,0.6)';
    ctx.beginPath(); ctx.arc(0, 0, S.reach * px, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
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
    if (m < 1) {
      var ux = c[0] / cd, uy = -c[1] / cd;
      arrow(ctx, clamp(cx + ux * n, x + 34, x + n - 34) - ux * 12, clamp(cy + uy * n, y + 34, y + n - 34) - uy * 12, ux, uy, 28, AREA, 3, 11);
    }
    ctx.restore();
    /* Her nose against the outline's, in figures, and the way to turn it. */
    var off = Math.abs(S.heading) * DEG, nc = S.square ? GOOD : WARN;
    ctx.fillStyle = 'rgba(4,10,14,0.85)'; ctx.fillRect(x + 2, y + 2, S.square ? 58 : 80, 16);
    text(ctx, 'NOSE', x + 6, y + 14, DIM, 9); text(ctx, Math.round(off) + '°', x + 32, y + 14, nc, 11);
    if (!S.square) turnArrow(ctx, x + 70, y + 11, 6, S.heading, nc);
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
    text(ctx, Math.abs(deg).toFixed(Math.abs(deg) < 9.95 ? 1 : 0) + '°' + (ok ? '' : ' !'), x + LW - 5, y + 11, col, 11, 'right');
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
    if (S.over) text(ctx, 'OVERSHOOT', e.x, e.y + 24, col, 12, 'center');
    ctx.restore();
    return true;
  }

  var api = { read: read, draw: draw, drawMarker: drawMarker, size: size, at: at, K_MIN: K_MIN, worldAt: worldAt,
              SHOW_KM: SHOW_KM, LOOK_S: LOOK_S, TOUCH_S: TOUCH_S, NOSE_DEG: NOSE_DEG, LEVEL_DEG: LEVEL_DEG, CLOSE_KM: CLOSE_KM, MARKER_KM: MARKER_KM };
  global.LandGuide = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
